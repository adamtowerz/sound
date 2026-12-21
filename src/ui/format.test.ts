import { describe, expect, it } from 'vitest';
import type { NumberParamSpec } from '../audio/types';
import { formatValue, fromUnit, toUnit } from './format';

const freq: NumberParamSpec = { id: 'f', label: 'F', type: 'number', min: 20, max: 20000, default: 220, scale: 'log', unit: 'Hz' };
const lin: NumberParamSpec = { id: 'l', label: 'L', type: 'number', min: -1, max: 1, default: 0 };

describe('slider mapping', () => {
  it('round-trips log and linear scales', () => {
    for (const spec of [freq, lin]) {
      for (const t of [0, 0.25, 0.5, 1]) expect(toUnit(spec, fromUnit(spec, t))).toBeCloseTo(t);
    }
  });

  it('puts the geometric mean at the middle of a log scale', () => {
    expect(fromUnit(freq, 0.5)).toBeCloseTo(Math.sqrt(20 * 20000));
  });

  it('clamps out-of-range values', () => {
    expect(toUnit(lin, 5)).toBe(1);
    expect(toUnit(lin, -5)).toBe(0);
  });
});

describe('formatValue', () => {
  it('formats units', () => {
    expect(formatValue(freq, 1200)).toBe('1.20 kHz');
    expect(formatValue(freq, 220)).toBe('220 Hz');
    expect(formatValue({ ...lin, unit: 's' }, 0.25)).toBe('250 ms');
  });

  it('keeps integer parameters whole', () => {
    const steps: NumberParamSpec = { id: 'n', label: 'N', type: 'number', min: 1, max: 16, default: 8, integer: true };
    expect(fromUnit(steps, 0.52)).toBe(9);
    expect(formatValue(steps, 8.4)).toBe('8');
  });
});
