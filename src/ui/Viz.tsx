/**
 * The data band: each module's live picture of what it's doing, drawn
 * full-bleed to the module's edges. Greys only; amber and red are reserved
 * for problems.
 */
import { useRef } from 'react';
import { engine } from '../audio/engine';
import type { ParamValues } from '../audio/types';
import { outputLevel } from '../audio/dsp/compressor';
import { num } from '../audio/util';
import type { BandKind } from '../canvas/layout';
import { COLORS, latest, levels, meterUnit, setupCanvas, useFrame } from './signal';

interface Props {
  kind: BandKind;
  nodeId: string;
  moduleType: string;
  params: ParamValues;
  width: number;
  height: number;
}

/** Points of rolling history kept for history and level bands (~5 s at 60 fps). */
const HISTORY = 300;
/** Envelopes retrigger quickly; a shorter window keeps each note readable (~1.5 s). */
const ENVELOPE_HISTORY = 90;
const FREQS = 160;

export function Viz({ kind, nodeId, moduleType, params, width, height }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const history = useRef<Float32Array<ArrayBuffer>>(new Float32Array(HISTORY));
  const head = useRef(0);
  const peakHold = useRef({ value: 0, at: 0 });
  const scopeBuf = useRef<Float32Array<ArrayBuffer> | null>(null);
  const lastPassed = useRef(0);
  const filterBufs = useRef<{ freqs: Float32Array<ArrayBuffer>; mag: Float32Array<ArrayBuffer>; spectrum?: Float32Array<ArrayBuffer> } | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  useFrame((now) => {
    const el = canvas.current;
    if (!el) return;
    const g = setupCanvas(el, width, height);
    g.fillStyle = COLORS.band;
    g.fillRect(0, 0, width, height);
    const analyser = engine.getAnalyser(nodeId);
    const p = paramsRef.current;

    const push = (v: number) => {
      history.current[head.current] = v;
      head.current = (head.current + 1) % HISTORY;
    };
    const span = moduleType === 'envelope' ? ENVELOPE_HISTORY : HISTORY;
    const historyPath = (mapY: (v: number) => number, w: number) => {
      g.beginPath();
      for (let i = 0; i < span; i++) {
        const v = history.current[(head.current + HISTORY - span + i) % HISTORY];
        const x = (i / (span - 1)) * w;
        if (i) g.lineTo(x, mapY(v));
        else g.moveTo(x, mapY(v));
      }
    };
    const fillUnder = (w: number, baseY: number) => {
      g.save();
      g.lineTo(w, baseY);
      g.lineTo(0, baseY);
      g.closePath();
      g.fillStyle = 'rgba(167,176,186,0.09)';
      g.fill();
      g.restore();
    };

    switch (kind) {
      case 'scope': {
        centreLine(g, width, height);
        if (!analyser) break;
        if (scopeBuf.current?.length !== analyser.fftSize) scopeBuf.current = new Float32Array(analyser.fftSize);
        const data = scopeBuf.current;
        analyser.getFloatTimeDomainData(data);
        const span = analyser.fftSize / 2;
        let start = 0;
        for (let i = 1; i < data.length - span; i++) {
          if (data[i - 1] <= 0 && data[i] > 0) {
            start = i;
            break;
          }
        }
        g.strokeStyle = COLORS.text;
        g.lineWidth = 1.2;
        g.beginPath();
        for (let i = 0; i < span; i++) {
          const x = (i / span) * width;
          const y = height / 2 - Math.max(-1, Math.min(1, data[start + i])) * (height / 2 - 6);
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.stroke();
        break;
      }

      case 'history': {
        // LFOs swing ±1 around the centre; envelopes rise from the floor.
        const bipolar = moduleType === 'lfo';
        if (bipolar) centreLine(g, width, height);
        push(analyser ? latest(analyser) : 0);
        const pad = 8;
        const mapY = bipolar ? (v: number) => height / 2 - Math.max(-1, Math.min(1, v)) * (height / 2 - pad) : (v: number) => height - pad - Math.max(0, Math.min(1, v)) * (height - pad * 2);
        historyPath(mapY, width);
        g.strokeStyle = COLORS.text;
        g.lineWidth = 1.2;
        g.stroke();
        historyPath(mapY, width);
        fillUnder(width, bipolar ? height / 2 : height);
        const last = history.current[(head.current + HISTORY - 1) % HISTORY];
        g.fillStyle = COLORS.bright;
        g.beginPath();
        g.arc(width - 3, mapY(last), 2.5, 0, Math.PI * 2);
        g.fill();
        break;
      }

      case 'filter': {
        if (!filterBufs.current) {
          const freqs = new Float32Array(FREQS);
          for (let i = 0; i < FREQS; i++) freqs[i] = 20 * 1000 ** (i / (FREQS - 1));
          filterBufs.current = { freqs, mag: new Float32Array(FREQS) };
        }
        const { freqs, mag } = filterBufs.current;
        const toX = (f: number) => (Math.log(f / 20) / Math.log(1000)) * width;
        // Spectrum of what comes out, as bars underneath the response curve.
        if (analyser) {
          const bins = (filterBufs.current.spectrum ??= new Float32Array(analyser.frequencyBinCount));
          analyser.getFloatFrequencyData(bins);
          const nyquist = analyser.context.sampleRate / 2;
          g.fillStyle = '#323943';
          const columns = 72;
          for (let c = 0; c < columns; c++) {
            const f0 = 20 * 1000 ** (c / columns);
            const f1 = 20 * 1000 ** ((c + 1) / columns);
            let peak = -Infinity;
            for (let b = Math.floor((f0 / nyquist) * bins.length); b <= Math.min(bins.length - 1, Math.floor((f1 / nyquist) * bins.length)); b++) peak = Math.max(peak, bins[b]);
            const h = Math.max(0, Math.min(1, (peak + 100) / 80)) * height;
            const x = toX(f0);
            g.fillRect(x, height - h, Math.max(1, toX(f1) - x - 1), h);
          }
        }
        if (engine.getResponse(nodeId, freqs, mag)) {
          const toY = (m: number) => height - Math.max(0, Math.min(1, (20 * Math.log10(Math.max(m, 1e-6)) + 36) / 60)) * height;
          g.strokeStyle = COLORS.text;
          g.lineWidth = 1.3;
          g.beginPath();
          for (let i = 0; i < FREQS; i++) {
            const x = toX(freqs[i]);
            if (i) g.lineTo(x, toY(mag[i]));
            else g.moveTo(x, toY(mag[i]));
          }
          g.stroke();
        }
        const fc = num(p.cutoff);
        g.strokeStyle = COLORS.dim;
        g.setLineDash([2, 3]);
        g.beginPath();
        g.moveTo(toX(fc), 0);
        g.lineTo(toX(fc), height);
        g.stroke();
        g.setLineDash([]);
        g.font = `400 8px 'Roboto Mono', monospace`;
        g.fillStyle = '#4A535E';
        for (const [f, t] of [[100, '100'], [1000, '1k'], [10000, '10k']] as const) g.fillText(t, toX(f) + 2, height - 4);
        break;
      }

      case 'level':
      case 'output': {
        const meterW = kind === 'output' ? 22 : 10;
        const lv = analyser ? levels(analyser) : { rms: 0, peak: 0 };
        push(meterUnit(lv.rms));
        const w = width - meterW - 10;
        const mapY = (v: number) => height - 6 - v * (height - 12);
        historyPath(mapY, w);
        g.strokeStyle = COLORS.text;
        g.lineWidth = 1.1;
        g.stroke();
        historyPath(mapY, w);
        fillUnder(w, height);
        if (kind === 'output') {
          // −14 dB reference line, a common loudness target.
          const ty = mapY((60 - 14) / 60);
          g.strokeStyle = COLORS.dim;
          g.setLineDash([2, 3]);
          g.beginPath();
          g.moveTo(0, ty);
          g.lineTo(w, ty);
          g.stroke();
          g.setLineDash([]);
          g.font = `400 8px 'Roboto Mono', monospace`;
          g.fillStyle = COLORS.dim;
          g.fillText('−14', 4, ty - 4);
        }
        const hold = peakHold.current;
        if (lv.peak >= hold.value || now - hold.at > 1500) peakHold.current = { value: lv.peak, at: now };
        meter(g, width - meterW - 4, 6, meterW, height - 12, meterUnit(lv.peak), meterUnit(peakHold.current.value));
        break;
      }

      case 'compressor': {
        // The transfer curve (input dB across, output dB up) with the signal's
        // live position on it, and a gain reduction meter hanging from the top.
        const lo = -60;
        const meterW = 8;
        const size = Math.min(width - meterW - 18, height - 12);
        const x0 = 6;
        const y0 = 6;
        const toX = (db: number) => x0 + ((db - lo) / -lo) * size;
        const toY = (db: number) => y0 + size - ((db - lo) / -lo) * size;
        const threshold = num(p.threshold);
        const ratio = num(p.ratio);
        g.strokeStyle = COLORS.meterOff;
        g.lineWidth = 1;
        g.strokeRect(x0 + 0.5, y0 + 0.5, size, size);
        g.beginPath();
        g.moveTo(toX(lo), toY(lo));
        g.lineTo(toX(0), toY(0));
        g.stroke();
        g.strokeStyle = COLORS.dim;
        g.setLineDash([2, 3]);
        g.beginPath();
        g.moveTo(toX(threshold) + 0.5, y0);
        g.lineTo(toX(threshold) + 0.5, y0 + size);
        g.stroke();
        g.setLineDash([]);
        g.strokeStyle = COLORS.text;
        g.lineWidth = 1.3;
        g.beginPath();
        for (let db = lo; db <= 0; db += 0.5) {
          const y = toY(outputLevel(db, threshold, ratio));
          if (db === lo) g.moveTo(toX(db), y);
          else g.lineTo(toX(db), y);
        }
        g.stroke();
        const s = engine.getStatus(nodeId)?.values;
        const level = s?.level ?? -Infinity;
        const reduction = s?.reduction ?? 0;
        if (level > lo) {
          const inDb = Math.min(0, level);
          g.fillStyle = COLORS.bright;
          g.beginPath();
          g.arc(toX(inDb), toY(inDb - reduction), 3, 0, Math.PI * 2);
          g.fill();
        }
        // Gain reduction, 0–24 dB, drawn downwards like a console GR meter.
        const mx = width - meterW - 6;
        g.fillStyle = COLORS.meterOff;
        g.fillRect(mx, y0, meterW, size);
        g.fillStyle = COLORS.text;
        g.fillRect(mx, y0, meterW, (Math.min(24, reduction) / 24) * size);
        g.font = `400 8px 'Roboto Mono', monospace`;
        g.fillStyle = '#4A535E';
        g.fillText('GR', mx - 1, y0 + size + 9 > height ? height - 2 : y0 + size + 9);
        // Below the curve: gain reduction over the last few seconds, hanging down, so pumping shows.
        push(Math.min(24, reduction) / 24);
        const top = y0 + size + 16;
        if (height - top > 30) {
          const h = height - top - 6;
          g.fillStyle = '#4A535E';
          g.fillText('GR, last 5 s', x0, top - 3);
          g.strokeStyle = COLORS.meterOff;
          g.strokeRect(x0 + 0.5, top + 0.5, width - 12, h);
          g.save();
          g.translate(x0, 0);
          historyPath((v) => top + v * h, width - 12);
          g.strokeStyle = COLORS.text;
          g.lineWidth = 1.1;
          g.stroke();
          g.restore();
        }
        break;
      }

      case 'valve': {
        // Open (filled) and closed over the last few seconds, with a mark for each tick let through.
        const s = engine.getStatus(nodeId)?.values;
        const passed = s?.passed ?? 0;
        push((s?.open ? 1 : 0) + (passed !== lastPassed.current ? 2 : 0));
        lastPassed.current = passed;
        const span = HISTORY;
        const w = width / span;
        for (let i = 0; i < span; i++) {
          const v = history.current[(head.current + i) % HISTORY];
          const x = i * w;
          if (v % 2) {
            g.fillStyle = 'rgba(167,176,186,0.14)';
            g.fillRect(x, 14, w + 0.5, height - 20);
          }
          if (v >= 2) {
            g.fillStyle = COLORS.bright;
            g.fillRect(x, 14, 1, height - 20);
          }
        }
        g.font = `600 11px 'Barlow Condensed', sans-serif`;
        g.fillStyle = s?.open ? COLORS.bright : COLORS.dim;
        g.fillText(s?.open ? 'Open' : 'Closed', 6, 11);
        break;
      }

      case 'rate': {
        // Input ticks (top) against output ticks (bottom) over two bars of input.
        const mult = Math.max(1, Math.round(num(p.mult)));
        const div = Math.max(1, Math.round(num(p.div)));
        const shift = Math.max(0, Math.round(num(p.shift)));
        const swing = num(p.swing);
        const window = 32;
        const pad = 6;
        const toX = (pos: number) => pad + (pos / window) * (width - pad * 2);
        const mid = height / 2;
        g.font = `400 8px 'Roboto Mono', monospace`;
        g.fillStyle = '#4A535E';
        g.fillText('In', pad, 11);
        g.fillText('Out', pad, mid + 11);
        for (let k = 0; k < window; k++) {
          g.fillStyle = k % 16 === 0 ? COLORS.text : k % 4 === 0 ? COLORS.dim : '#3A424C';
          g.fillRect(toX(k), 16, 1, mid - 22);
        }
        for (let j = 0; ; j++) {
          const pos = shift + (j * div) / mult + (j % 2 === 1 ? (swing * div) / mult : 0);
          if (pos >= window) break;
          g.fillStyle = COLORS.bright;
          g.fillRect(toX(pos) - 0.5, mid + 16, 2, mid - 22);
        }
        const status = engine.getStatus(nodeId);
        if (status?.playing && status.step !== undefined) {
          const x = toX(((status.step - 1) % window + window) % window);
          g.strokeStyle = COLORS.dim;
          g.setLineDash([2, 3]);
          g.beginPath();
          g.moveTo(x + 0.5, 12);
          g.lineTo(x + 0.5, height - 2);
          g.stroke();
          g.setLineDash([]);
        }
        break;
      }

      case 'delay': {
        const time = num(p.time);
        const fb = num(p.feedback);
        const warn = fb >= DELAY_FEEDBACK_WARNING;
        const span = Math.max(2, Math.min(8, time * 10));
        const toX = (t: number) => 4 + (t / span) * (width - 8);
        const top = 18;
        for (let i = 0; i * time <= span; i++) {
          const h = (i === 0 ? 1 - num(p.mix) : num(p.mix) * fb ** (i - 1)) * (height - top - 4);
          g.fillStyle = i === 0 ? COLORS.text : warn ? COLORS.warning : COLORS.text;
          g.globalAlpha = i === 0 ? 1 : 0.4 + 0.6 * fb ** (i - 1);
          g.fillRect(toX(i * time), height - 2 - h, 1.6, h);
        }
        g.globalAlpha = 1;
        const rt60 = fb > 0 ? (time * Math.log(1000)) / -Math.log(fb) : 0;
        g.font = `400 8px 'Roboto Mono', monospace`;
        g.fillStyle = warn ? COLORS.warning : COLORS.dim;
        g.textAlign = 'right';
        g.fillText(fb > 0 ? `RT60 ≈ ${rt60 < 10 ? rt60.toFixed(1) : Math.round(rt60)} s` : 'no feedback', width - 6, 11);
        g.textAlign = 'left';
        break;
      }
    }
  }, kind !== 'keyboard' && kind !== 'sequencer');

  return <canvas ref={canvas} className="viz" style={{ width, height }} />;
}

/** Feedback at or above this rings for a long time; flagged in amber. */
export const DELAY_FEEDBACK_WARNING = 0.85;

function centreLine(g: CanvasRenderingContext2D, width: number, height: number) {
  g.strokeStyle = COLORS.meterOff;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, Math.round(height / 2) + 0.5);
  g.lineTo(width, Math.round(height / 2) + 0.5);
  g.stroke();
}

function meter(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, level: number, hold: number) {
  const segments = 24;
  const seg = h / segments;
  for (let s = 0; s < segments; s++) {
    const on = (s + 0.5) / segments < level;
    const isHold = Math.min(segments - 1, Math.floor(hold * segments)) === s && hold > 0;
    g.fillStyle = !on && !isHold ? COLORS.meterOff : s >= segments - 1 ? COLORS.alarm : s >= segments - 4 ? COLORS.warning : COLORS.text;
    g.fillRect(x, y + h - (s + 1) * seg + 1, w, seg - 1.5);
  }
}
