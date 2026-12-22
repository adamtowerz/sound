/**
 * Reading live values out of analysers for the UI. Several drawings follow the
 * same signal (a module's own band, its header, the cables and knobs it
 * feeds), so each analyser is read at most once per frame.
 */
import { claimResize, frameNumber, resolution } from './frames';

interface Reading {
  frame: number;
  samples: Float32Array<ArrayBuffer>;
  levels?: { rms: number; peak: number };
}

const readings = new WeakMap<AnalyserNode, Reading>();

function read(analyser: AnalyserNode): Reading {
  let r = readings.get(analyser);
  if (!r) readings.set(analyser, (r = { frame: -1, samples: new Float32Array(analyser.fftSize) }));
  if (r.frame !== frameNumber) {
    analyser.getFloatTimeDomainData(r.samples);
    r.frame = frameNumber;
    r.levels = undefined;
  }
  return r;
}

/** The analyser's latest samples. Shared: don't write to it or keep it past this frame. */
export function samples(analyser: AnalyserNode): Float32Array<ArrayBuffer> {
  return read(analyser).samples;
}

/** The most recent sample: the instantaneous value of a modulation signal. */
export function latest(analyser: AnalyserNode): number {
  const buf = samples(analyser);
  return buf[buf.length - 1];
}

/** RMS and peak over the analyser's window. */
export function levels(analyser: AnalyserNode): { rms: number; peak: number } {
  const r = read(analyser);
  if (r.levels) return r.levels;
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < r.samples.length; i++) {
    const v = r.samples[i];
    sum += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  return (r.levels = { rms: Math.sqrt(sum / r.samples.length), peak });
}

/** Level in dBFS mapped to 0–1 over a −60…0 dB range, for meters. */
export function meterUnit(linear: number): number {
  if (linear <= 1e-6) return 0;
  return Math.min(1, Math.max(0, (20 * Math.log10(linear) + 60) / 60));
}

export function formatDb(linear: number): string {
  if (linear <= 1e-5) return '−∞ dB';
  return `${(20 * Math.log10(linear)).toFixed(1).replace('-', '−')} dB`;
}

/** Design tokens shared by canvas-drawn UI; mirrors the CSS variables in styles.css. */
export const COLORS = {
  bg: '#14171B',
  disabled: '#41474F',
  disabledText: '#8D959E',
  band: '#181C21',
  line: '#2C323A',
  face: '#23282F',
  meterOff: '#262B32',
  dim: '#6B7580',
  text: '#A7B0BA',
  bright: '#E6EAEE',
  cable: '#59636F',
  cableHot: '#B4BDC7',
  selection: '#4AA8FF',
  warning: '#FFB020',
  alarm: '#FF4D4F',
};

const ACTIVITY_STEPS = 24;
const ramps = new Map<string, string[]>();

/** A colour between `a` and `b` in a fixed number of steps, so small wobbles in a signal don't repaint anything. */
export function activityColor(a: string, b: string, t: number): string {
  const key = a + b;
  let ramp = ramps.get(key);
  if (!ramp) ramps.set(key, (ramp = Array.from({ length: ACTIVITY_STEPS + 1 }, (_, i) => mix(a, b, i / ACTIVITY_STEPS))));
  return ramp[Math.round(Math.min(1, Math.max(0, t)) * ACTIVITY_STEPS)];
}

/** Linear blend between two #rrggbb colours. */
export function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const k = Math.min(1, Math.max(0, t));
  return `rgb(${pa.map((c, i) => Math.round(c + (pb[i] - c) * k)).join(',')})`;
}

const canvasScale = () => (window.devicePixelRatio || 1) * resolution;

/** Whether a canvas is still waiting to be redrawn at the resolution the zoom calls for. */
export function wantsResize(canvas: HTMLCanvasElement, width: number): boolean {
  return canvas.width !== Math.round(width * canvasScale());
}

/** Sizes a canvas for the zoom and the device pixel ratio, and returns a context in CSS pixels. */
export function setupCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
  // A new canvas has no choice; the rest take turns.
  if (wantsResize(canvas, width) && (claimResize() || !canvas.dataset.sized)) {
    canvas.width = Math.round(width * canvasScale());
    canvas.height = Math.round(height * canvasScale());
    canvas.dataset.sized = 'true';
    fonts.delete(canvas);
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  return g;
}

const fonts = new WeakMap<HTMLCanvasElement, string>();

/** Sets the font if it isn't already: assigning it makes the browser bring the page's styles up to date first. */
export function setFont(g: CanvasRenderingContext2D, font: string) {
  if (fonts.get(g.canvas) === font) return;
  g.font = font;
  fonts.set(g.canvas, font);
}
