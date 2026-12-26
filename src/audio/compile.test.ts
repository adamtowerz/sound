import { describe, expect, it } from 'vitest';
import { compile, MACRO, type Patch, type PatchNode } from './compile';
import { edgeKey, eventRanks, validEdges, type GraphEdge } from './graph';

const node = (id: string, type: string, patch?: Patch): PatchNode => ({ id, type, params: {}, patch });
const edge = (text: string): GraphEdge => {
  const [source, sourceHandle, target, targetHandle] = text.split(/ -> |\./);
  return { source, sourceHandle, target, targetHandle };
};
const wires = (patch: Patch) => compile(patch).edges.map(edgeKey).sort();

/** In → filter → Out, with a knob on the cutoff. */
const filterMacro: Patch = {
  nodes: [node('in', 'audioIn'), node('knob', 'controlIn'), node('f', 'filter'), node('out', 'audioOut')],
  edges: ['in.out -> f.in', 'knob.out -> f.cutoff', 'f.out -> out.in'].map(edge),
  audioOuts: ['out'],
};

describe('compiling macros', () => {
  it('leaves a patch without macros as it is', () => {
    const patch: Patch = { nodes: [node('a', 'oscillator'), node('b', 'output')], edges: [edge('a.out -> b.in')] };
    expect(compile(patch).edges).toEqual(patch.edges);
    expect(compile(patch).nodes.map((n) => n.id)).toEqual(['a', 'b']);
  });

  it('puts the insides in place of the macro, joined to the cables outside', () => {
    const patch: Patch = {
      nodes: [node('osc', 'oscillator'), node('lfo', 'lfo'), node('m', MACRO, filterMacro), node('o', 'output')],
      edges: ['osc.out -> m.in', 'lfo.out -> m.knob', 'm.out -> o.in'].map(edge),
    };
    const graph = compile(patch);
    expect(graph.nodes.map((n) => n.id)).toEqual(['osc', 'lfo', 'm/in', 'm/knob', 'm/f', 'm/out', 'o']);
    expect(wires(patch)).toEqual(['osc:out->m/in:in', 'lfo:out->m/knob:in', 'm/in:out->m/f:in', 'm/knob:out->m/f:cutoff', 'm/f:out->m/out:in', 'm/out:out->o:in'].sort());
    expect(validEdges(graph).edges).toHaveLength(graph.edges.length);
    expect(graph.monitors).toEqual({ m: [{ node: 'm/out' }] });
  });

  it('keeps two copies of a macro apart, and macros inside macros', () => {
    const outer: Patch = { nodes: [node('in', 'audioIn'), node('m', MACRO, filterMacro), node('out', 'audioOut')], edges: ['in.out -> m.in', 'm.out -> out.in'].map(edge), audioOuts: ['out'] };
    const patch: Patch = { nodes: [node('osc', 'oscillator'), node('x', MACRO, outer), node('y', MACRO, outer)], edges: ['osc.out -> x.in', 'x.out -> y.in'].map(edge) };
    const graph = compile(patch);
    expect(new Set(graph.nodes.map((n) => n.id)).size).toBe(graph.nodes.length);
    expect(wires(patch)).toContain('x/out:out->y/in:in');
    expect(wires(patch)).toContain('y/m/f:out->y/m/out:in');
    expect(graph.monitors).toMatchObject({ x: [{ node: 'x/out' }], 'x/m': [{ node: 'x/m/out' }] });
  });

  it('sends notes straight to what plays them, and to the socket for its light', () => {
    const voice: Patch = { nodes: [node('n', 'notesIn'), node('osc', 'oscillator'), node('env', 'envelope')], edges: ['n.out -> osc.pitch', 'n.out -> env.gate'].map(edge) };
    const nested: Patch = { nodes: [node('n', 'notesIn'), node('v', MACRO, voice)], edges: [edge('n.out -> v.n')] };
    const patch: Patch = { nodes: [node('seq', 'sequencer'), node('m', MACRO, nested)], edges: [edge('seq.notes -> m.n')] };
    expect(wires(patch)).toEqual(['seq:notes->m/n:in', 'seq:notes->m/v/env:gate', 'seq:notes->m/v/n:in', 'seq:notes->m/v/osc:pitch'].sort());
  });

  it('keeps the order events arrive in: what controls a module still hears a tick before it does', () => {
    // The clock reaches the sequencer both directly and through the valve inside the macro.
    const inner: Patch = { nodes: [node('c', 'clockIn'), node('valve', 'valve'), node('o', 'clockOut')], edges: ['c.out -> valve.clock', 'valve.out -> o.in'].map(edge) };
    const graph = compile({ nodes: [node('clock', 'clock'), node('m', MACRO, inner), node('seq', 'sequencer')], edges: ['clock.clock -> seq.clock', 'clock.clock -> m.c', 'm.o -> seq.reset'].map(edge) });
    const ranks = eventRanks(graph);
    expect(ranks.get('m/valve')!).toBeGreaterThan(ranks.get('seq')!);
  });

  it('does not count an empty audio socket as a cable, e.g. into a sidechain', () => {
    const ducker: Patch = { nodes: [node('in', 'audioIn'), node('side', 'audioIn'), node('c', 'compressor')], edges: ['in.out -> c.in', 'side.out -> c.side'].map(edge) };
    const patch = (edges: string[]): Patch => ({ nodes: [node('osc', 'oscillator'), node('m', MACRO, ducker)], edges: edges.map(edge) });
    expect(wires(patch(['osc.out -> m.in']))).not.toContain('m/side:out->m/c:side');
    expect(wires(patch(['osc.out -> m.in', 'osc.out -> m.side']))).toContain('m/side:out->m/c:side');
  });

  it('survives a loop of interface nodes', () => {
    const loop: Patch = { nodes: [node('i', 'notesIn'), node('o', 'notesOut')], edges: [edge('i.out -> o.in')] };
    expect(() => compile({ nodes: [node('k', 'keys'), node('m', MACRO, loop)], edges: ['m.o -> m.i', 'k.notes -> m.i'].map(edge) })).not.toThrow();
  });

  describe('disabled', () => {
    const off = (n: PatchNode): PatchNode => ({ ...n, disabled: true });
    const disabled = (patch: Patch) => compile(patch).nodes.filter((n) => n.disabled).map((n) => n.id);

    it('passes a macro’s sound through as a whole, switching only its outputs', () => {
      const m: Patch = { ...filterMacro, nodes: [...filterMacro.nodes, node('extra', 'audioOut')], audioOuts: ['out', 'extra'], bypass: { out: 'in' } };
      const patch = (macro: PatchNode): Patch => ({ nodes: [node('osc', 'oscillator'), macro, node('o', 'output')], edges: ['osc.out -> m.in', 'm.out -> o.in'].map(edge) });
      const on = patch(node('m', MACRO, m));
      expect(disabled(on)).toEqual([]);
      expect(disabled(patch(off(node('m', MACRO, m))))).toEqual(['m/out', 'm/extra']);
      // Same cables either way, so nothing is rebuilt and the engine can fade.
      expect(wires(on)).toContain('m/in:out->m/out:through');
      expect(wires(patch(off(node('m', MACRO, m))))).toEqual(wires(on));
      expect(validEdges(compile(on)).edges).toHaveLength(compile(on).edges.length);
    });

    it('routes events around a disabled macro, and holds back those made inside', () => {
      const m: Patch = { nodes: [node('c', 'clockIn'), node('r', 'rate'), node('o', 'clockOut')], edges: ['c.out -> r.clock', 'r.out -> o.in'].map(edge), bypass: { o: 'c' } };
      const patch = (macro: PatchNode): Patch => ({ nodes: [node('clk', 'clock'), macro, node('seq', 'sequencer')], edges: ['clk.clock -> m.c', 'm.o -> seq.clock'].map(edge) });
      expect(wires(patch(node('m', MACRO, m)))).toContain('m/r:out->seq:clock');
      const bypassed = wires(patch(off(node('m', MACRO, m))));
      expect(bypassed).toContain('clk:clock->seq:clock');
      expect(bypassed).toContain('clk:clock->m/r:clock');
      expect(bypassed).not.toContain('m/r:out->seq:clock');
    });

    it('silences an Output anywhere inside a disabled macro, and keeps modules disabled inside an enabled one', () => {
      const inner: Patch = { nodes: [off(node('f', 'filter')), node('o', 'output')], edges: [] };
      const outer: Patch = { nodes: [node('n', MACRO, inner)], edges: [] };
      expect(disabled({ nodes: [node('m', MACRO, outer)], edges: [] })).toEqual(['m/n/f']);
      expect(disabled({ nodes: [off(node('m', MACRO, outer))], edges: [] })).toEqual(['m/n/f', 'm/n/o']);
    });
  });
});

describe('listening to a group', () => {
  const patch = (extra: string[] = [], groups: Record<string, string[]> = {}): Patch => ({
    nodes: [node('a', 'oscillator'), node('b', 'oscillator'), node('f', 'filter'), node('lfo', 'lfo'), node('amp', 'amp'), node('m', MACRO, filterMacro), node('o', 'output')],
    edges: ['a.out -> f.in', 'b.out -> f.in', 'lfo.out -> f.cutoff', 'f.out -> amp.in', ...extra].map(edge),
    groups,
  });
  const heard = (members: string[], extra?: string[]) => compile(patch(extra, { g: members })).monitors!.g.map((o) => (o.port ? `${o.node}.${o.port}` : o.node)).sort();

  it('changes nothing in the graph', () => {
    const { nodes, edges } = compile(patch([], { g: ['a', 'f'] }));
    expect({ nodes, edges }).toEqual({ nodes: compile(patch()).nodes, edges: compile(patch()).edges });
  });

  it('is hearing all the sound that leaves it, once each', () => {
    expect(heard(['a', 'b', 'f', 'lfo'])).toEqual(['f.out']);
    expect(heard(['a', 'b'])).toEqual(['a.out', 'b.out']);
    expect(heard(['a', 'b', 'f'], ['f.out -> o.in', 'a.out -> amp.in'])).toEqual(['a.out', 'f.out']);
  });

  it('leaves out cables that only turn a knob', () => {
    expect(heard(['a', 'lfo'])).toEqual(['a.out']);
    expect(heard(['a', 'lfo'], ['lfo.out -> m.knob'])).toEqual(['a.out']);
    expect(heard(['lfo'])).toEqual([]);
  });

  it('takes in macros on either side of its edge', () => {
    expect(heard(['f', 'amp'], ['amp.out -> m.in'])).toEqual(['amp.out']);
    expect(heard(['m', 'amp'], ['amp.out -> m.in', 'm.out -> o.in'])).toEqual(['m/out']);
  });

  it('is hearing its Output, or what is left unplugged, when nothing leaves', () => {
    expect(heard(['a', 'b', 'f', 'lfo', 'amp', 'o'], ['amp.out -> o.in'])).toEqual(['o']);
    expect(heard(['a', 'b', 'f', 'lfo', 'amp'])).toEqual(['amp.out']);
  });

  it('works inside a macro', () => {
    const inner: Patch = { ...filterMacro, groups: { g: ['f', 'knob'], end: ['f', 'out'] } };
    const { monitors } = compile({ nodes: [node('m', MACRO, inner)], edges: [] });
    expect(monitors!['m/g']).toEqual([{ node: 'm/f', port: 'out' }]);
    expect(monitors!['m/end']).toEqual([{ node: 'm/out' }]);
  });
});
