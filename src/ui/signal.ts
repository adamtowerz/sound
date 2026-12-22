/**
 * Reading live values out of analysers for the UI. Everything here runs once
 * per animation frame per visible control, so buffers are shared.
 */
import { useEffect, useRef } from 'react';

const buffers = new Map<number, Float32Array<ArrayBuffer>>();

function timeDomain(analyser: AnalyserNode) {
  let buf = buffers.get(analyser.fftSize);
  if (!buf) buffers.set(analyser.fftSize, (buf = new Float32Array(analyser.fftSize)));
  analyser.getFloatTimeDomainData(buf);
  return buf;
}

/** The most recent sample: the instantaneous value of a modulation signal. */
export function latest(analyser: AnalyserNode): number {
  const buf = timeDomain(analyser);
  return buf[buf.length - 1];
}

/** RMS and peak over the analyser's window. */
export function levels(analyser: AnalyserNode): { rms: number; peak: number } {
  const buf = timeDomain(analyser);
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i];
    sum += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  return { rms: Math.sqrt(sum / buf.length), peak };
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

/** Runs `draw` every animation frame while mounted; `draw` may change between renders. */
export function useFrame(draw: (now: number) => void, active = true) {
  const ref = useRef(draw);
  ref.current = draw;
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const tick = (now: number) => {
      ref.current(now);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);
}

/** Design tokens shared by canvas-drawn UI; mirrors the CSS variables in styles.css. */
export const COLORS = {
  bg: '#14171B',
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

/** Linear blend between two #rrggbb colours. */
export function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const k = Math.min(1, Math.max(0, t));
  return `rgb(${pa.map((c, i) => Math.round(c + (pb[i] - c) * k)).join(',')})`;
}

/** Sizes a canvas for the device pixel ratio and returns a context in CSS pixels. */
export function setupCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return g;
}
