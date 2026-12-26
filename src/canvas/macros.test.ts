import { describe, expect, it } from 'vitest';
import { compile } from '../audio/compile';
import { validEdges } from '../audio/graph';
import { getModule } from '../audio/modules';
import { BUILT_IN_MACROS, buildMacro } from './builtInMacros';
import { HEADER_HEIGHT } from './layout';
import { describeModule, miniatureOf, moduleCount, PAGE, patchOf, type MacroContent } from './macros';
import type { ModuleShape } from './ModuleShapeUtil';

const shapeOf = (macro: MacroContent) => ({ type: 'module', props: { moduleType: 'macro', params: {}, macro } }) as unknown as ModuleShape;

describe('macro interface', () => {
  const content = buildMacro('Test', ({ module, wire }) => {
    module('c', 'controlIn', 0, 300, { name: 'Tone', value: 0.4, home: '0.25' });
    module('b', 'audioIn', 500, 200, { name: 'Side' });
    module('a', 'notesIn', 0, 400);
    module('d', 'audioIn', 0, 100);
    module('f', 'filter', 300, 0);
    module('o2', 'audioOut', 900, 200, { name: 'Wet' });
    module('o1', 'audioOut', 900, 100, { name: 'Dry' });
    wire('d', 'out', 'f', 'in');
  });
  const { def, layout, params } = describeModule(shapeOf(content));

  it('has its sockets in the order of the nodes inside, top to bottom, whatever their kind', () => {
    expect(def!.inputs.map((p) => p.label)).toEqual(['In', 'Side', 'Tone', 'Notes']);
    expect(def!.outputs.map((p) => p.label)).toEqual(['Dry', 'Wet']);
    expect(layout.rows.map((r) => r.id)).toEqual(def!.inputs.map((p) => p.id));
    const ys = def!.inputs.map((p) => layout.ports[p.id].y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
  });

  it('has a knob for each control, which resets to where it was left inside', () => {
    const row = layout.rows.find((r) => r.label === 'Tone')!;
    expect(row.param).toMatchObject({ type: 'number', default: 0.25 });
    expect(row.depth).toBeDefined();
    expect(params[row.param!.id]).toBe(0.4);
  });

  it('draws cables from its own sockets on into the parts', () => {
    const { boxes, cables } = miniatureOf(content);
    expect(boxes.map((b) => b.label)).toEqual(['Filter']);
    expect(cables[0].from).toEqual({ x: 0, y: layout.ports['shape:d'].y - HEADER_HEIGHT });
  });
});

describe.each(BUILT_IN_MACROS)('built-in macro: $label', ({ content }) => {
  const patch = patchOf(content);

  it('uses real modules with settings in range, and only wires that connect', () => {
    for (const n of patch.nodes) {
      const spec = getModule(n.type)!;
      expect(spec, n.type).toBeDefined();
      for (const [id, value] of Object.entries(n.params)) {
        const p = spec.params.find((s) => s.id === id);
        expect(p, `${n.id} ${id}`).toBeDefined();
        if (p?.type !== 'number') continue;
        expect(value, `${n.id} ${id}`).toBeGreaterThanOrEqual(p.min);
        expect(value, `${n.id} ${id}`).toBeLessThanOrEqual(p.max);
      }
    }
    expect(validEdges(patch).edges).toHaveLength(patch.edges.length);
    expect(compile({ nodes: [{ id: 'm', type: 'macro', params: {}, patch }], edges: [] }).nodes).toHaveLength(patch.nodes.length);
  });

  it('has no overlapping modules, and is far smaller outside than in', () => {
    const boxes = content.shapes.filter((s): s is ModuleShape => s.type === 'module').map((s) => ({ id: s.id, x: s.x, y: s.y, ...describeModule(s).layout }));
    const hits = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).map((b) => `${a.id} / ${b.id}`));
    expect(hits).toEqual([]);
    const { layout } = describeModule(shapeOf(content));
    expect(layout.width).toBeLessThan(400);
    expect(layout.height).toBeLessThan(330);
    if (moduleCount(content)) for (const b of miniatureOf(content).boxes) expect(b.y + b.height).toBeLessThanOrEqual(layout.band.height);
  });
});

describe('groups inside a macro', () => {
  const flat = buildMacro('Test', ({ module, wire }) => {
    module('in', 'audioIn', 0, 300);
    module('side', 'audioIn', 0, 100);
    module('f', 'filter', 300, 40);
    module('g', 'filter', 700, 90);
    module('out', 'audioOut', 1100, 100);
    wire('in', 'out', 'f', 'in');
    wire('f', 'out', 'g', 'in');
    wire('g', 'out', 'out', 'in');
  });
  // The same modules in the same places, two of them in a group within a group.
  const group = (id: string, parentId: string, x: number, y: number) => ({ ...flat.shapes[0], id: `shape:${id}`, type: 'group', parentId, x, y, props: {} }) as unknown as MacroContent['shapes'][number];
  const held = ['shape:in', 'shape:f'];
  const grouped: MacroContent = {
    ...flat,
    shapes: [
      group('outer', PAGE, 100, 50),
      group('inner', 'shape:outer', -30, 200),
      ...flat.shapes.map((s) => (held.includes(s.id) ? ({ ...s, parentId: 'shape:inner', x: s.x - 70, y: s.y - 250 } as typeof s) : s)),
    ],
  };

  it('change neither its sockets, its picture nor its patch, apart from saying who is in them', () => {
    expect(describeModule(shapeOf(grouped)).def!.inputs.map((p) => p.id)).toEqual(describeModule(shapeOf(flat)).def!.inputs.map((p) => p.id));
    expect(miniatureOf(grouped)).toEqual(miniatureOf(flat));
    expect({ ...patchOf(grouped), groups: {} }).toEqual(patchOf(flat));
    expect(patchOf(grouped).groups).toEqual({ 'shape:outer': held, 'shape:inner': held });
  });
});
