import { describe, expect, it } from 'vitest';
import { validEdges, type AudioGraph } from '../audio/graph';
import { getModule } from '../audio/modules';
import { getModuleLayout } from './layout';
import { PATCHES } from './patches';

describe.each(PATCHES)('patch: $label', (patch) => {
  const boxes: { name: string; x: number; y: number; w: number; h: number }[] = [];
  const clipped: [string, string, string][] = [];
  const graph: AudioGraph = { nodes: [], edges: [] };
  patch.build({
    module(name, type, x, y, params = {}) {
      const { width, height } = getModuleLayout(type);
      boxes.push({ name, x, y, w: width, h: height });
      graph.nodes.push({ id: name, type, params });
    },
    wire(source, sourceHandle, target, targetHandle) {
      graph.edges.push({ source, sourceHandle, target, targetHandle });
    },
    clip(_x, _y, _axis, wires) {
      clipped.push(...wires);
    },
  });

  it('uses real modules, with settings in range', () => {
    for (const n of graph.nodes) {
      const def = getModule(n.type)!;
      expect(def, n.type).toBeDefined();
      for (const [id, value] of Object.entries(n.params)) {
        const spec = def.params.find((p) => p.id === id);
        expect(spec, `${n.id} ${id}`).toBeDefined();
        if (spec?.type === 'number') {
          expect(value, `${n.id} ${id}`).toBeGreaterThanOrEqual(spec.min);
          expect(value, `${n.id} ${id}`).toBeLessThanOrEqual(spec.max);
        }
        if (spec?.type === 'enum') expect(spec.options).toContain(value);
      }
    }
  });

  it('has only wires that connect', () => {
    expect(validEdges(graph).edges).toHaveLength(graph.edges.length);
  });

  it('clips only wires it has', () => {
    for (const [from, to, port] of clipped) expect(graph.edges.some((e) => e.source === from && e.target === to && e.targetHandle === port)).toBe(true);
  });

  it('has no overlapping modules', () => {
    const hits = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map((b) => `${a.name} / ${b.name}`));
    expect(hits).toEqual([]);
  });
});
