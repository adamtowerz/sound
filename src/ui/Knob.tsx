import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import type { NumberParamSpec, ParamValue } from '../audio/types';
import type { ControlParam } from '../canvas/layout';
import { formatValue, fromUnit, toUnit } from './format';
import { COLORS, setupCanvas, useFrame } from './signal';

/** What a patched cable is doing to this row right now, in the knob's own units. */
export interface LiveState {
  /** The parameter's effective value including modulation. */
  value?: number;
  /** Incoming signal level, 0–1, shown as a meter on the outer ring. */
  meter?: number;
  /** Text to show instead of the formatted value. */
  text?: string;
}

interface Props {
  label: string;
  param?: ControlParam;
  value?: ParamValue;
  onChange?(value: ParamValue): void;
  /**
   * Modulation depth, set by dragging the outer ring. `span` is how far a
   * full-scale cable moves the value, in the parameter's units.
   */
  depth?: { spec: NumberParamSpec; value: number; span: number; onChange(value: number): void };
  /** Polled every frame while set, i.e. while a cable is patched in. */
  live?: () => LiveState | null;
  selected?: boolean;
  warn?: boolean;
}

export const KNOB_SIZE = 34;
const R = 10;
const RING = R + 4;
const A0 = Math.PI * 0.75;
const A1 = Math.PI * 2.25;
const ang = (u: number) => A0 + (A1 - A0) * Math.min(1, Math.max(0, u));
/** Pixels of vertical drag for the full range. */
const DRAG_RANGE = 160;

const unitOf = (param: ControlParam, value: ParamValue) =>
  param.type === 'enum' ? Math.max(0, param.options.indexOf(String(value))) / Math.max(1, param.options.length - 1) : toUnit(param, Number(value));

/**
 * A parameter knob: a 270° arc with the value and its live readout below.
 * Drag vertically to set (Shift for fine), double-click to reset, click an
 * option knob to step through its options. When a modulation cable is
 * patched, the outer ring shows how far it moves the value (drag the ring to
 * change the depth) and a dot shows where it is now.
 */
export function Knob({ label, param, value, onChange, depth, live, selected, warn }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const valueText = useRef<HTMLSpanElement>(null);
  const drag = useRef<{ mode: 'value' | 'depth'; y: number; unit: number; moved: boolean } | null>(null);

  const formatted = param && value !== undefined ? formatParam(param, value) : '';

  const draw = () => {
    const el = canvas.current;
    if (!el) return;
    const g = setupCanvas(el, KNOB_SIZE, KNOB_SIZE);
    const state = live?.() ?? null;
    const c = KNOB_SIZE / 2;
    g.clearRect(0, 0, KNOB_SIZE, KNOB_SIZE);
    g.lineCap = 'butt';

    // track
    g.strokeStyle = COLORS.line;
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(c, c, R, A0, A1);
    g.stroke();

    const accent = selected ? COLORS.selection : COLORS.bright;
    if (state?.meter !== undefined) {
      g.strokeStyle = selected ? COLORS.selection : COLORS.text;
      g.globalAlpha = 0.75;
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(c, c, RING, A0, ang(state.meter));
      g.stroke();
      g.globalAlpha = 1;
    }

    if (param && value !== undefined) {
      const u = unitOf(param, value);
      if (param.type === 'enum') {
        g.strokeStyle = COLORS.dim;
        g.lineWidth = 1;
        const n = param.options.length - 1;
        for (let i = 0; i <= n; i++) {
          const a = ang(i / Math.max(1, n));
          g.beginPath();
          g.moveTo(c + Math.cos(a) * (R + 2.5), c + Math.sin(a) * (R + 2.5));
          g.lineTo(c + Math.cos(a) * (R + 4.5), c + Math.sin(a) * (R + 4.5));
          g.stroke();
        }
      }
      const bipolar = param.type === 'number' && param.min < 0 && param.max > 0;
      const from = bipolar ? toUnit(param as NumberParamSpec, 0) : 0;
      const modulated = state?.value !== undefined;
      g.strokeStyle = warn ? COLORS.warning : modulated ? COLORS.dim : COLORS.text;
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(c, c, R, ang(Math.min(from, u)), ang(Math.max(from, u)));
      g.stroke();

      let pointer = u;
      if (modulated && param.type === 'number') {
        const lu = toUnit(param, state.value!);
        if (depth) {
          const a = toUnit(param, Number(value) - depth.span);
          const b = toUnit(param, Number(value) + depth.span);
          g.strokeStyle = selected ? COLORS.selection : COLORS.text;
          g.globalAlpha = 0.55;
          g.lineWidth = 1.4;
          g.beginPath();
          g.arc(c, c, RING, ang(Math.min(a, b)), ang(Math.max(a, b)));
          g.stroke();
          g.globalAlpha = 1;
        }
        g.strokeStyle = accent;
        g.lineWidth = 2.5;
        g.beginPath();
        g.arc(c, c, R, ang(Math.min(u, lu)), ang(Math.max(u, lu)));
        g.stroke();
        g.fillStyle = accent;
        g.beginPath();
        g.arc(c + Math.cos(ang(lu)) * RING, c + Math.sin(ang(lu)) * RING, 2, 0, Math.PI * 2);
        g.fill();
        pointer = lu;
      }

      g.fillStyle = COLORS.face;
      g.beginPath();
      g.arc(c, c, R - 4.5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = COLORS.bright;
      g.lineWidth = 1.5;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(c + Math.cos(ang(pointer)) * 1.5, c + Math.sin(ang(pointer)) * 1.5);
      g.lineTo(c + Math.cos(ang(pointer)) * (R - 5), c + Math.sin(ang(pointer)) * (R - 5));
      g.stroke();
    }

    if (valueText.current) {
      const text =
        state?.text ??
        (state?.value !== undefined && param?.type === 'number' ? formatValue(param, state.value) : formatted);
      if (valueText.current.textContent !== text) valueText.current.textContent = text;
    }
  };

  useFrame(draw, !!live);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(draw);

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !param || value === undefined) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = rect.width / KNOB_SIZE;
    const dist = Math.hypot(e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2) / scale;
    const mode = depth && dist > R + 2 ? 'depth' : 'value';
    const unit = mode === 'depth' ? toUnit(depth!.spec, depth!.value) : unitOf(param, value);
    drag.current = { mode, y: e.clientY / scale, unit, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || !param) return;
    const scale = e.currentTarget.getBoundingClientRect().width / KNOB_SIZE;
    const dy = d.y - e.clientY / scale;
    if (Math.abs(dy) > 2) d.moved = true;
    if (!d.moved) return;
    const u = Math.min(1, Math.max(0, d.unit + (dy / DRAG_RANGE) * (e.shiftKey ? 0.1 : 1)));
    if (d.mode === 'depth') depth!.onChange(fromUnit(depth!.spec, u));
    else if (param.type === 'enum') onChange?.(param.options[Math.round(u * (param.options.length - 1))]);
    else onChange?.(fromUnit(param, u));
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    // A click on an option knob steps to the next option.
    if (d && !d.moved && param?.type === 'enum' && value !== undefined) {
      const i = param.options.indexOf(String(value));
      onChange?.(param.options[(i + 1) % param.options.length]);
    }
  };

  const onDoubleClick = (e: MouseEvent<HTMLCanvasElement>) => {
    if (!param) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = rect.width / KNOB_SIZE;
    const dist = Math.hypot(e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2) / scale;
    if (depth && dist > R + 2) depth.onChange(depth.spec.default);
    else onChange?.(param.default);
  };

  return (
    <div className={`knob ${selected ? 'selected' : ''} ${warn ? 'warn' : ''}`}>
      <canvas
        ref={canvas}
        className={param ? 'knob-dial' : 'knob-meter'}
        style={{ width: KNOB_SIZE, height: KNOB_SIZE }}
        title={param ? `${label}: drag to set, Shift for fine, double-click to reset${depth ? '. Drag the outer ring to set modulation depth' : ''}` : label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={onDoubleClick}
      />
      <span className="knob-label">{label}</span>
      <span className="knob-value" ref={valueText}>
        {formatted}
      </span>
    </div>
  );
}

const ABBREVIATIONS: Record<string, string> = {
  sine: 'Sin',
  triangle: 'Tri',
  sawtooth: 'Saw',
  square: 'Sqr',
  lowpass: 'LP',
  highpass: 'HP',
  bandpass: 'BP',
  notch: 'Notch',
};

export function formatParam(param: ControlParam, value: ParamValue): string {
  if (param.type === 'enum') {
    const v = String(value);
    return ABBREVIATIONS[v] ?? v.charAt(0).toUpperCase() + v.slice(1);
  }
  return formatValue(param, Number(value));
}
