import { describe, expect, it } from 'vitest';
import { calm, modulated, recentSteps, steady } from './dsp/pitch';
import { octaveRange } from '../ui/pitchViz';

describe('pitch trace', () => {
  it('sums up the latest steps of a signal, oldest first', () => {
    const steps = recentSteps(Float32Array.from([9, 9, 1, 3, 5, 7]), 2, 2);
    expect(steps).toEqual([{ min: 1, max: 3, mean: 2 }, { min: 5, max: 7, mean: 6 }]);
  });

  it('repeats the oldest step when asked for more than there is', () => {
    expect(recentSteps(Float32Array.from([1, 1, 2, 2]), 2, 4).map((s) => s.mean)).toEqual([1, 1, 1, 2]);
  });

  it('leaves out a step that has only just begun', () => {
    expect(recentSteps(Float32Array.from([1, 1, 2, 2, 9]), 2, 2, 1).map((s) => s.mean)).toEqual([1, 2]);
  });

  it('adds FM in Hz and detune in cents', () => {
    expect(modulated(55, steady(200), steady(0)).mean).toBe(255);
    expect(modulated(55, steady(0), steady(1200)).mean).toBeCloseTo(110);
    expect(modulated(440, { min: -100, max: 100, mean: 0 }, steady(0))).toEqual({ min: 340, max: 540, mean: 440 });
  });

  it('evens out modulation too fast to follow, but keeps a kick drum’s fall sharp', () => {
    const wobble = Array.from({ length: 40 }, (_, i) => ({ min: i % 2 ? 200 : 100, max: i % 2 ? 400 : 300, mean: i % 2 ? 300 : 200 }));
    const [a, b] = calm(wobble).slice(19, 21);
    expect([a!.min, a!.max]).toEqual([100, 400]);
    expect(Math.abs(a!.mean - b!.mean)).toBeLessThan(10);
    const kick = Array.from({ length: 40 }, (_, i) => {
      // Up in a millisecond, then falling with a 15 ms time constant, in steps of about 4 ms.
      const at = (step: number) => 55 + 200 * Math.exp((-(step - 10) * 4.17) / 15);
      return i < 10 ? steady(55) : i === 10 ? { min: 55, max: 255, mean: 220 } : { min: at(i + 1), max: at(i), mean: at(i + 0.5) };
    });
    expect(calm(kick)).toEqual(kick);
  });

  it('shows whole octaves, at least two, around what it has to fit', () => {
    // A1 sits between C1 and C2.
    const [low, high] = octaveRange(55, 55);
    expect(high - low).toBe(2);
    expect(low).toBeLessThanOrEqual(1);
    expect(high).toBeGreaterThanOrEqual(2);
    expect(octaveRange(55, 255)).toEqual([1, 4]);
  });
});
