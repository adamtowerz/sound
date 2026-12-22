import { describe, expect, it } from 'vitest';
import { resolutionFor, turnsFor } from './frames';

describe('frame loop', () => {
  it('draws everything every frame until there are too many modules in view, then takes turns', () => {
    expect(turnsFor(0)).toBe(1);
    expect(turnsFor(45)).toBe(1);
    expect(turnsFor(46)).toBe(2);
    expect(turnsFor(180)).toBe(4);
    expect(turnsFor(10, true)).toBe(1);
    expect(turnsFor(180, true)).toBeGreaterThan(turnsFor(180));
  });

  it('gives canvases enough pixels for the zoom, in powers of two, within limits', () => {
    expect(resolutionFor(1)).toBe(1);
    expect(resolutionFor(0.34)).toBe(0.5);
    expect(resolutionFor(1.6)).toBe(2);
    expect(resolutionFor(0.05)).toBe(0.25);
    expect(resolutionFor(8)).toBe(4);
  });
});
