import { expect, it } from 'vitest';
import { findPort } from './graph';
import { MODULES } from './modules';

it.each(MODULES.map((m) => [m.type, m] as const))('%s: passes inputs only to outputs of the same kind when disabled', (type, def) => {
  for (const [out, input] of Object.entries(def.bypass ?? {})) {
    const from = findPort(type, 'inputs', input);
    expect(from).toBeDefined();
    expect(findPort(type, 'outputs', out)?.kind).toBe(from!.kind);
  }
});

it('every processor passes its signal through when disabled', () => {
  for (const m of MODULES.filter((m) => m.category === 'processor')) expect(Object.values(m.bypass ?? {})).toEqual(['in']);
});

it('an arranger plays nothing when disabled, rather than every lane at once', () => {
  expect(MODULES.find((m) => m.type === 'arranger')!.bypass).toBeUndefined();
});
