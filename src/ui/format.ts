import type { NumberParamSpec } from '../audio/types';

/** Slider position (0–1) to parameter value. */
export function fromUnit(spec: NumberParamSpec, t: number): number {
  const v = spec.scale === 'log' ? spec.min * (spec.max / spec.min) ** t : spec.min + (spec.max - spec.min) * t;
  return spec.integer ? Math.round(v) : v;
}

/** Parameter value to slider position (0–1). */
export function toUnit(spec: NumberParamSpec, value: number): number {
  const t =
    spec.scale === 'log'
      ? Math.log(value / spec.min) / Math.log(spec.max / spec.min)
      : (value - spec.min) / (spec.max - spec.min);
  return Math.min(1, Math.max(0, t));
}

export function formatValue(spec: NumberParamSpec, value: number): string {
  const unit = spec.unit ?? '';
  if (unit === 'Hz' && value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 1 : 2)} kHz`;
  if (unit === 's' && value < 1) return `${Math.round(value * 1000)} ms`;
  if (spec.integer) return unit ? `${Math.round(value)} ${unit}` : String(Math.round(value));
  const abs = Math.abs(value);
  const text = abs >= 100 ? value.toFixed(0) : abs >= 10 ? value.toFixed(1) : value.toFixed(2);
  return unit ? `${text} ${unit}` : text;
}
