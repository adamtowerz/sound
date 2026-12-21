import type { ModuleDefinition, ParamValue, ParamValues } from './types';

/** MIDI note number to frequency in Hz (A4 = 69 = 440 Hz). */
export function mtof(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

/** Moves a parameter smoothly to avoid zipper noise and clicks. */
export function glide(param: AudioParam, value: number, ctx: BaseAudioContext, timeConstant = 0.01) {
  param.setTargetAtTime(value, ctx.currentTime, timeConstant);
}

/**
 * Freezes a parameter at its current value from `time` on, cancelling later
 * automation. Firefox lacks cancelAndHoldAtTime, so fall back to an
 * approximation there.
 */
export function holdAt(param: AudioParam, time: number) {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(time);
  } else {
    param.cancelScheduledValues(time);
    param.setValueAtTime(param.value, time);
  }
}

export function num(value: ParamValue): number {
  return typeof value === 'number' ? value : Number(value);
}

export function defaultParams(def: ModuleDefinition): ParamValues {
  return Object.fromEntries(def.params.map((p) => [p.id, p.default]));
}

/** Fills in parameters missing from saved data (e.g. added in a later version). */
export function withDefaults(def: ModuleDefinition, params: ParamValues | undefined): ParamValues {
  return { ...defaultParams(def), ...params };
}

/** Parameters shown as generic controls (sliders, option buttons). */
export function controlParams(def: ModuleDefinition) {
  return def.params.filter((p) => p.type !== 'data');
}
