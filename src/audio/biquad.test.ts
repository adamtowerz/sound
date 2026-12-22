import { describe, expect, it } from 'vitest';
import { biquadResponse } from './dsp/biquad';

const db = (mode: string, cutoff: number, q: number, at: number) => {
  const out = new Float32Array(1);
  biquadResponse(mode, cutoff, q, 48000, new Float32Array([at]), out);
  return 20 * Math.log10(out[0]);
};

describe('filter response', () => {
  it('peaks at the cutoff by the resonance, in dB, for low- and highpass', () => {
    expect(db('lowpass', 1000, 12, 1000)).toBeCloseTo(12, 2);
    expect(db('highpass', 1000, 12, 1000)).toBeCloseTo(12, 2);
  });

  it('passes and stops the right sides', () => {
    expect(db('lowpass', 1000, 1, 50)).toBeCloseTo(0, 1);
    expect(db('lowpass', 1000, 1, 8000)).toBeLessThan(-30);
    expect(db('highpass', 1000, 1, 16000)).toBeCloseTo(0, 1);
    expect(db('highpass', 1000, 1, 100)).toBeLessThan(-30);
    expect(db('bandpass', 1000, 5, 1000)).toBeCloseTo(0, 3);
    expect(db('bandpass', 1000, 5, 100)).toBeLessThan(-20);
    expect(db('notch', 1000, 5, 1000)).toBeLessThan(-60);
    expect(db('notch', 1000, 5, 100)).toBeCloseTo(0, 1);
  });

  it('follows the cutoff', () => {
    expect(db('lowpass', 4000, 1, 2000)).toBeGreaterThan(db('lowpass', 500, 1, 2000) + 20);
  });
});
