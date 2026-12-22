import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import type { NumberParamSpec, ParamValue } from '../audio/types';
import type { ControlParam } from '../canvas/layout';
import { formatValue, fromUnit, toUnit } from './format';
import { useFrame } from './frames';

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
  /** The module it's on. */
  nodeId: string;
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
  /** It only scales a cable, and there isn't one, so it does nothing for now. It can still be set. */
  idle?: boolean;
  warn?: boolean;
}

export const KNOB_SIZE = 34;
const R = 10;
const RING = R + 4;
/** The centre. */
const C = KNOB_SIZE / 2;
const A0 = Math.PI * 0.75;
const A1 = Math.PI * 2.25;
const ang = (u: number) => A0 + (A1 - A0) * Math.min(1, Math.max(0, u));
/** Positions in steps of about half a degree: finer can't be seen. */
const snap = (u: number) => Math.round(Math.min(1, Math.max(0, u)) * 500) / 500;
const pointerPath = (u: number) => {
  const at = (r: number) => `${(C + Math.cos(ang(u)) * r).toFixed(2)} ${(C + Math.sin(ang(u)) * r).toFixed(2)}`;
  return `M ${at(1.5)} L ${at(R - 5)}`;
};

/** SVG path along the dial between two positions (0–1), in either order. */
function arc(radius: number, a: number, b: number): string {
  const from = ang(Math.min(a, b));
  const to = ang(Math.max(a, b));
  if (to - from < 1e-4) return '';
  const point = (t: number) => `${(C + Math.cos(t) * radius).toFixed(2)} ${(C + Math.sin(t) * radius).toFixed(2)}`;
  return `M ${point(from)} A ${radius} ${radius} 0 ${to - from > Math.PI ? 1 : 0} 1 ${point(to)}`;
}
const TRACK = arc(R, 0, 1);

/** A tick around the dial for each option. */
const optionTicks = (count: number) =>
  Array.from({ length: count }, (_, i) => {
    const a = ang(i / Math.max(1, count - 1));
    const at = (r: number) => `${(C + Math.cos(a) * r).toFixed(2)} ${(C + Math.sin(a) * r).toFixed(2)}`;
    return `M ${at(R + 2.5)} L ${at(R + 4.5)}`;
  }).join(' ');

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
export function Knob({ nodeId, label, param, value, onChange, depth, live, selected, idle, warn }: Props) {
  const valueText = useRef<HTMLSpanElement>(null);
  const ring = useRef<SVGPathElement>(null);
  const change = useRef<SVGPathElement>(null);
  const dot = useRef<SVGCircleElement>(null);
  const pointer = useRef<SVGPathElement>(null);
  /** What the live parts last showed, so a steady signal costs nothing. */
  const shown = useRef('');
  const drag = useRef<{ mode: 'value' | 'depth'; y: number; unit: number; moved: boolean } | null>(null);

  const formatted = param && value !== undefined ? formatParam(param, value) : '';
  const unit = param && value !== undefined ? unitOf(param, value) : 0;
  const bipolar = param?.type === 'number' && param.min < 0 && param.max > 0;
  const origin = bipolar ? toUnit(param, 0) : 0;
  const depthArc =
    depth && live && param?.type === 'number'
      ? arc(RING, toUnit(param, Number(value) - depth.span), toUnit(param, Number(value) + depth.span))
      : undefined;

  /** Moves the parts that follow a cable. Everything else only changes with a render. */
  const follow = (settle: boolean) => {
    const state = live?.() ?? null;
    const at = state?.value !== undefined && param?.type === 'number' ? snap(toUnit(param, state.value)) : undefined;
    const meter = state?.meter !== undefined ? snap(state.meter) : undefined;
    const key = `${at} ${meter}`;
    if (key !== shown.current) {
      shown.current = key;
      if (!depthArc) ring.current?.setAttribute('d', meter === undefined ? '' : arc(RING, 0, meter));
      change.current?.setAttribute('d', at === undefined ? '' : arc(R, unit, at));
      dot.current?.setAttribute('visibility', at === undefined ? 'hidden' : 'visible');
      if (at !== undefined) {
        dot.current?.setAttribute('cx', String(C + Math.cos(ang(at)) * RING));
        dot.current?.setAttribute('cy', String(C + Math.sin(ang(at)) * RING));
      }
      pointer.current?.setAttribute('d', pointerPath(at ?? unit));
    }
    if (settle && valueText.current) {
      const text = state?.text ?? (param || live ? undefined : '—') ?? (state?.value !== undefined && param?.type === 'number' ? formatValue(param, state.value) : formatted);
      if (valueText.current.textContent !== text) valueText.current.textContent = text;
    }
  };

  useFrame(nodeId, (_, settle) => follow(settle), { active: !!live });
  useLayoutEffect(() => {
    shown.current = '';
    follow(true);
  });

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !param || value === undefined) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = rect.width / KNOB_SIZE;
    const dist = Math.hypot(e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2) / scale;
    const mode = depth && dist > R + 2 ? 'depth' : 'value';
    const unit = mode === 'depth' ? toUnit(depth!.spec, depth!.value) : unitOf(param, value);
    drag.current = { mode, y: e.clientY / scale, unit, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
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

  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!param) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = rect.width / KNOB_SIZE;
    const dist = Math.hypot(e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2) / scale;
    if (depth && dist > R + 2) depth.onChange(depth.spec.default);
    else onChange?.(param.default);
  };

  return (
    <div className={`knob ${selected ? 'selected' : ''} ${idle ? 'idle' : ''} ${warn ? 'warn' : ''}`}>
      <div
        className={param ? 'knob-dial' : 'knob-meter'}
        style={{ width: KNOB_SIZE, height: KNOB_SIZE }}
        title={param ? `${label}: drag to set, Shift for fine, double-click to reset${idle ? '. Does nothing until a cable is patched in' : ''}${depth ? '. Drag the outer ring to set modulation depth' : ''}` : label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={onDoubleClick}
      >
        {/* No opacity or transforms on the parts: with hundreds of knobs in view, each one adds to the browser's layer sorting. */}
        <svg width={KNOB_SIZE} height={KNOB_SIZE}>
          <path className="knob-track" d={TRACK} />
          <path className="knob-ring" ref={ring} d={depthArc ?? ''} strokeOpacity={depthArc ? 0.55 : 0.75} />
          {param && (
            <>
              {param.type === 'enum' && <path className="knob-options" d={optionTicks(param.options.length)} />}
              <path className={live && param.type === 'number' ? 'knob-value-arc modulated' : 'knob-value-arc'} d={arc(R, origin, unit)} />
              <path className="knob-change" ref={change} />
              <circle className="knob-dot" ref={dot} r={2} visibility="hidden" />
              <circle className="knob-cap" cx={C} cy={C} r={R - 4.5} />
              <path className="knob-pointer" ref={pointer} d={pointerPath(unit)} />
            </>
          )}
        </svg>
      </div>
      <span className="knob-label">{label}</span>
      {/* Written by follow(), which knows what a cable is making of it. */}
      <span className="knob-value" ref={valueText} />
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
