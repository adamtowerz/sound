import { describe, expect, it } from 'vitest';
import { canConnect, diffGraph, validEdges, type AudioGraph } from './graph';

const osc = { id: 'osc', type: 'oscillator', params: { frequency: 220 } };
const out = { id: 'out', type: 'output', params: { volume: 0.8 } };
const wire = { source: 'osc', sourceHandle: 'out', target: 'out', targetHandle: 'in' };

describe('diffGraph', () => {
  it('adds everything to an empty graph', () => {
    const d = diffGraph({ nodes: [], edges: [] }, { nodes: [osc, out], edges: [wire] });
    expect(d.addedNodes.map((n) => n.id)).toEqual(['osc', 'out']);
    expect(d.addedEdges).toEqual([wire]);
    expect(d.removedNodes).toEqual([]);
  });

  it('reports only changed params', () => {
    const prev: AudioGraph = { nodes: [osc, out], edges: [wire] };
    const next: AudioGraph = { nodes: [{ ...osc, params: { frequency: 440 } }, out], edges: [wire] };
    const d = diffGraph(prev, next);
    expect(d.paramChanges).toEqual([{ id: 'osc', param: 'frequency', value: 440 }]);
    expect(d.addedNodes).toEqual([]);
    expect(d.addedEdges).toEqual([]);
  });

  it('reports modules switched on or off, without rebuilding them', () => {
    const off = { ...osc, disabled: true };
    const d = diffGraph({ nodes: [osc, out], edges: [wire] }, { nodes: [off, { ...out, disabled: false }], edges: [wire] });
    expect(d.toggledNodes).toEqual([off]);
    expect([d.addedNodes, d.removedNodes, d.addedEdges, d.removedEdges]).toEqual([[], [], [], []]);
    expect(diffGraph({ nodes: [off], edges: [] }, { nodes: [osc], edges: [] }).toggledNodes).toEqual([osc]);
  });

  it('is empty when nothing changed', () => {
    const g: AudioGraph = { nodes: [osc, out], edges: [wire] };
    const d = diffGraph(g, { nodes: [...g.nodes], edges: [{ ...wire }] });
    expect(Object.values(d).every((list) => list.length === 0)).toBe(true);
  });

  it('removes nodes and their edges', () => {
    const d = diffGraph({ nodes: [osc, out], edges: [wire] }, { nodes: [out], edges: [] });
    expect(d.removedNodes.map((n) => n.id)).toEqual(['osc']);
    expect(d.removedEdges).toEqual([wire]);
  });

  it('replaces a node whose type changed, reconnecting its edges', () => {
    const lfo = { id: 'osc', type: 'lfo', params: {} };
    const d = diffGraph({ nodes: [osc, out], edges: [wire] }, { nodes: [lfo, out], edges: [wire] });
    expect(d.removedNodes).toEqual([osc]);
    expect(d.addedNodes).toEqual([lfo]);
    expect(d.removedEdges).toEqual([wire]);
    expect(d.addedEdges).toEqual([wire]);
  });
});

describe('canConnect', () => {
  it('allows matching kinds', () => {
    expect(canConnect('oscillator', 'out', 'filter', 'in')).toBe(true);
    expect(canConnect('lfo', 'out', 'filter', 'cutoff')).toBe(true);
    expect(canConnect('keys', 'notes', 'envelope', 'gate')).toBe(true);
  });

  it('rejects mismatched kinds and unknown ports', () => {
    expect(canConnect('keys', 'notes', 'filter', 'in')).toBe(false);
    expect(canConnect('oscillator', 'out', 'oscillator', 'pitch')).toBe(false);
    expect(canConnect('oscillator', 'nope', 'filter', 'in')).toBe(false);
    expect(canConnect('output', 'in', 'filter', 'in')).toBe(false);
  });
});

describe('validEdges', () => {
  it('drops edges to missing nodes', () => {
    const g = validEdges({ nodes: [osc], edges: [wire] });
    expect(g.edges).toEqual([]);
  });

  it('returns the same graph when all edges are valid', () => {
    const g: AudioGraph = { nodes: [osc, out], edges: [wire] };
    expect(validEdges(g)).toBe(g);
  });
});
