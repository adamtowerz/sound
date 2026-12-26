import { describe, expect, it } from 'vitest';
import { GROUP_COLORS, LABEL_HEIGHT, placeLabels, type LabelSpot } from './groupLook';

describe('group colours', () => {
  it('are 28 different ones', () => {
    expect(GROUP_COLORS).toHaveLength(28);
    for (const key of ['id', 'label', 'fill'] as const) expect(new Set(GROUP_COLORS.map((c) => c[key])).size).toBe(28);
  });
});

describe('group labels', () => {
  const spot = (id: string, x: number, y: number, depth = 0, width = 60): LabelSpot => ({ id, x, y, width, depth });

  it('sit just above their frames when there is room', () => {
    const tops = placeLabels([spot('a', 0, 100), spot('b', 200, 100)]);
    expect(tops.get('a')).toBe(tops.get('b'));
    expect(tops.get('a')! + LABEL_HEIGHT).toBeLessThan(100);
  });

  it('put an outer group above the one inside it', () => {
    const tops = placeLabels([spot('outer', 0, 98), spot('inner', 2, 100, 1)]);
    expect(tops.get('inner')).toBe(placeLabels([spot('inner', 2, 100, 1)]).get('inner'));
    expect(tops.get('outer')! + LABEL_HEIGHT).toBeLessThanOrEqual(tops.get('inner')!);
  });

  it('never cover each other, however crowded', () => {
    const spots = Array.from({ length: 40 }, (_, i) => spot(`${i}`, (i * 37) % 200, (i * 53) % 90, i % 4, 30 + ((i * 17) % 60)));
    const tops = placeLabels(spots);
    for (const a of spots) {
      for (const b of spots) {
        if (a === b || a.x >= b.x + b.width || b.x >= a.x + a.width) continue;
        expect(Math.abs(tops.get(a.id)! - tops.get(b.id)!)).toBeGreaterThanOrEqual(LABEL_HEIGHT);
      }
    }
  });
});
