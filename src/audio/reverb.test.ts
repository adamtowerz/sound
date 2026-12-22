import { describe, expect, it } from 'vitest';
import { decayAt, ReverbCore, type ReverbParams } from './dsp/reverb';

const SR = 48000;
const BLOCK = 128;

/** Runs `input(i)` (the same on both sides unless `right` is given) through a reverb. */
function render(seconds: number, params: ReverbParams | ((t: number) => ReverbParams), input: (i: number) => number, right = input) {
  const core = new ReverbCore(SR);
  const n = Math.ceil((seconds * SR) / BLOCK) * BLOCK;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let at = 0; at < n; at += BLOCK) {
    const inL = Float32Array.from({ length: BLOCK }, (_, i) => input(at + i));
    const inR = Float32Array.from({ length: BLOCK }, (_, i) => right(at + i));
    core.process(inL, inR, L.subarray(at, at + BLOCK), R.subarray(at, at + BLOCK), typeof params === 'function' ? params(at / SR) : params);
  }
  return { L, R };
}

const rms = (x: Float32Array, from: number, to: number) => {
  const part = x.subarray(Math.round(from * SR), Math.round(to * SR));
  return Math.sqrt(part.reduce((s, v) => s + v * v, 0) / part.length);
};
/** A tone that swells and fades over 0.2 s: a hard edge would add a click of other frequencies. */
const burst = (hz: number) => (i: number) => (i < 0.2 * SR ? Math.sin((2 * Math.PI * hz * i) / SR) * Math.sin((Math.PI * i) / (0.2 * SR)) ** 2 : 0);
const noise = () => {
  let seed = 1;
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
};
const hall: ReverbParams = { size: 1, decay: 2, damping: 20000, mix: 1 };

/** Seconds per 60 dB, from the tail's level over two windows. */
function measureDecay(hz: number, p: ReverbParams) {
  const { L } = render(1.6, p, burst(hz));
  const db = 20 * Math.log10(rms(L, 0.4, 0.7) / rms(L, 1.2, 1.5));
  return (0.8 * 60) / db;
}

describe('reverb', () => {
  it('passes only the dry signal at mix 0', () => {
    const { L, R } = render(0.1, { ...hall, mix: 0 }, burst(440));
    expect(L[1000]).toBeCloseTo(burst(440)(1000), 5);
    expect(R[1000]).toBeCloseTo(burst(440)(1000), 5);
  });

  it('fades by 60 dB in the decay time', () => {
    for (const decay of [1, 2, 4]) {
      const measured = measureDecay(300, { ...hall, decay });
      expect(measured / decay).toBeGreaterThan(0.8);
      expect(measured / decay).toBeLessThan(1.25);
    }
  });

  it('damps treble sooner, by about as much as the display says', () => {
    const p = { ...hall, decay: 3, damping: 4000 };
    const highs = measureDecay(5000, p);
    expect(highs).toBeLessThan(measureDecay(300, p) / 2);
    expect(highs / decayAt(5000, p)).toBeGreaterThan(0.7);
    expect(highs / decayAt(5000, p)).toBeLessThan(1.4);
  });

  it('keeps about the same loudness whatever the decay and size', () => {
    const level = (p: Partial<ReverbParams>) => rms(render(6, { ...hall, ...p }, noise()).L, 5, 6);
    const reference = level({});
    for (const p of [{ decay: 0.5 }, { decay: 8 }, { size: 0.2 }, { size: 3 }]) {
      expect(Math.abs(20 * Math.log10(level(p) / reference))).toBeLessThan(4);
    }
  });

  it('spreads a mono sound across both sides', () => {
    const { L, R } = render(1, hall, noise());
    let lr = 0;
    for (let i = SR / 2; i < SR; i++) lr += L[i] * R[i];
    expect(Math.abs(lr / (SR / 2) / (rms(L, 0.5, 1) * rms(R, 0.5, 1)))).toBeLessThan(0.3);
  });

  it('stays bounded at the extremes, and while every knob is moving', () => {
    const wild = (t: number): ReverbParams => ({ size: t % 0.2 < 0.1 ? 0.1 : 3, decay: 60, damping: t % 0.3 < 0.15 ? 200 : 20000, mix: 1 });
    for (const p of [{ ...hall, size: 0.1, decay: 60 }, { ...hall, size: 3, decay: 0.1 }, wild]) {
      const { L, R } = render(4, p, noise());
      for (const x of [L, R]) expect(x.every((v) => Math.abs(v) < 8)).toBe(true);
    }
  });

  it('falls all the way to silence', () => {
    const { L } = render(3, { ...hall, decay: 0.1 }, burst(300));
    expect(rms(L, 2.9, 3)).toBeLessThan(1e-9);
  });
});
