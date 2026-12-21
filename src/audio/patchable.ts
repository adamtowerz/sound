/**
 * Every number parameter can be patched. A module declares only the inputs
 * that are part of its design (audio in, notes, and any modulation input with
 * bespoke wiring, like the filter's cutoff); this gives every other number
 * parameter a modulation input of its own, plus a hidden depth parameter.
 *
 * The engine implements these generically (see engine.ts): into the
 * parameter's AudioParam when the module exposes one, otherwise by sampling
 * the cable at control rate and calling setParam.
 */
import type { ModuleDefinition, NumberParamSpec, ParamSpec, PortSpec } from './types';

/** Suffix of the depth parameter belonging to parameter `id`. */
export const DEPTH_SUFFIX = '.mod';
/** A quarter of the parameter's range per unit of signal: audible, not extreme. */
export const DEFAULT_DEPTH = 0.25;

export const depthId = (param: string) => `${param}${DEPTH_SUFFIX}`;

export function withParamInputs(def: ModuleDefinition): ModuleDefinition {
  const linked = new Set(def.inputs.flatMap((p) => [p.param, p.depthParam]).filter(Boolean));
  const taken = new Set(def.inputs.map((p) => p.id));
  const inputs: PortSpec[] = [];
  const params: ParamSpec[] = [];
  for (const p of def.params) {
    if (p.type !== 'number' || linked.has(p.id)) continue;
    if (taken.has(p.id)) throw new Error(`${def.type}: parameter "${p.id}" clashes with an input of the same id`);
    inputs.push({ id: p.id, label: p.label, kind: 'audio', modulation: true, param: p.id, depthParam: depthId(p.id), depthUnit: 'range' });
    params.push({ id: depthId(p.id), label: `${p.label} depth`, type: 'number', min: -1, max: 1, default: DEFAULT_DEPTH });
  }
  return { ...def, inputs: [...def.inputs, ...inputs], params: [...def.params, ...params] };
}

/** How far a cable at full scale (±1) moves `param`, in the parameter's own units. */
export function depthSpan(port: PortSpec, param: NumberParamSpec, depth: number): number {
  return port.depthUnit === 'range' ? depth * (param.max - param.min) : depth;
}
