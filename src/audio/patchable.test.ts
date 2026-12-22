import { describe, expect, it } from 'vitest';
import { getModule, MODULES } from './modules';
import { depthId, depthSpan, withParamInputs } from './patchable';
import type { ModuleDefinition, NumberParamSpec } from './types';

describe('patchable parameters', () => {
  it('adds a modulation input and a depth parameter for each number parameter without an input', () => {
    const filter = getModule('filter')!;
    const res = filter.inputs.find((p) => p.id === 'resonance');
    expect(res).toMatchObject({ kind: 'audio', modulation: true, param: 'resonance', depthParam: depthId('resonance'), depthUnit: 'range' });
    expect(filter.params.find((p) => p.id === depthId('resonance'))).toMatchObject({ type: 'number', min: -1, max: 1 });
  });

  it('leaves parameters alone that a module already drives from an input, and skips option parameters', () => {
    const filter = getModule('filter')!;
    expect(filter.inputs.filter((p) => p.param === 'cutoff').map((p) => p.id)).toEqual(['cutoff']);
    expect(filter.inputs.some((p) => p.param === 'modDepth' || p.param === 'mode')).toBe(false);
    expect(getModule('amp')!.inputs.map((p) => p.id)).toEqual(['in', 'cv']);
  });

  it('refuses a parameter whose id clashes with an existing input', () => {
    const def = {
      type: 'x',
      inputs: [{ id: 'rate', label: 'Rate', kind: 'audio' }],
      params: [{ id: 'rate', label: 'Rate', type: 'number', min: 0, max: 1, default: 0 }],
    } as unknown as ModuleDefinition;
    expect(() => withParamInputs(def)).toThrow(/clashes/);
  });

  it('measures depth in the parameter’s units, or as a fraction of its range', () => {
    const cutoff = getModule('filter')!.params.find((p) => p.id === 'cutoff') as NumberParamSpec;
    expect(depthSpan({ id: 'c', label: 'c', kind: 'audio' }, cutoff, 600)).toBe(600);
    const tempo = getModule('clock')!.params.find((p) => p.id === 'tempo') as NumberParamSpec;
    expect(depthSpan({ id: 't', label: 't', kind: 'audio', depthUnit: 'range' }, tempo, 0.5)).toBe((tempo.max - tempo.min) / 2);
  });
});

describe('knobs that only scale a cable', () => {
  it('start above zero, so a new cable is heard', () => {
    for (const def of MODULES) {
      for (const port of def.inputs.filter((p) => p.modulation && p.param && !p.depthParam)) {
        const param = def.params.find((p) => p.id === port.param) as NumberParamSpec;
        expect(param.default, `${def.type}.${param.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('are only the oscillator’s pitch mod, which is dimmed until patched', () => {
    const found = MODULES.flatMap((def) => def.inputs.filter((p) => p.modulation && p.param && !p.depthParam).map((p) => `${def.type}.${p.param}`));
    expect(found).toEqual(['oscillator.fmAmount']);
  });
});
