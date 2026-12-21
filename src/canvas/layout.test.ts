import { describe, expect, it } from 'vitest';
import { MODULES } from '../audio/modules';
import { controlParams } from '../audio/util';
import { buildRows, getModuleLayout, HEADER_HEIGHT, KNOB_COLUMN } from './layout';

describe('module rows', () => {
  it('puts every input first, then every remaining parameter, each exactly once', () => {
    for (const def of MODULES) {
      const rows = buildRows(def);
      expect(rows.slice(0, def.inputs.length).map((r) => r.port?.id)).toEqual(def.inputs.map((p) => p.id));
      const shown = rows.flatMap((r) => [r.param?.id, r.depth?.id]).filter(Boolean);
      expect(new Set(shown).size).toBe(shown.length);
      expect(new Set(shown)).toEqual(new Set(controlParams(def).map((p) => p.id)));
    }
  });

  it('drives a parameter from the input that names it, with its depth on the same knob', () => {
    const filter = MODULES.find((m) => m.type === 'filter')!;
    const cutoff = buildRows(filter).find((r) => r.id === 'cutoff')!;
    expect(cutoff.port?.id).toBe('cutoff');
    expect(cutoff.param?.id).toBe('cutoff');
    expect(cutoff.depth?.id).toBe('modDepth');
  });
});

describe('module layout', () => {
  it('puts inputs on the left edge at their row, and outputs on the right edge of the data band', () => {
    for (const def of MODULES) {
      const layout = getModuleLayout(def.type);
      for (const row of layout.rows) {
        if (!row.port) continue;
        expect(layout.ports[row.port.id]).toMatchObject({ x: 0, y: row.y, terminal: 'end' });
      }
      for (const out of def.outputs) {
        const p = layout.ports[out.id];
        expect(p.x).toBe(layout.width);
        expect(p.y).toBeGreaterThan(HEADER_HEIGHT);
        expect(p.y).toBeLessThan(layout.height);
      }
      expect(layout.band.x).toBe(KNOB_COLUMN);
      expect(layout.band.x + layout.band.width).toBe(layout.width);
      // Every row fits inside the module.
      const last = layout.rows[layout.rows.length - 1];
      if (last) expect(last.y).toBeLessThan(layout.height);
    }
  });
});
