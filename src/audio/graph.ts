/**
 * The audio engine's view of the patch: just modules, their parameters and
 * the connections between ports. Positions and other UI state live elsewhere.
 * Pure functions only, so they can be unit tested without Web Audio.
 */
import { getModule } from './modules';
import type { ParamValues, PortSpec } from './types';

export interface GraphNode {
  id: string;
  type: string;
  params: ParamValues;
  /** Passes its input through, or goes quiet, instead of doing its job (see ModuleDefinition.bypass). */
  disabled?: boolean;
}

export interface GraphEdge {
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
}

export interface AudioGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** What to listen to when something that isn't a node is soloed: for a macro its first audio output, for a group all the sound that leaves it. */
  monitors?: Record<string, Outlet[]>;
}

/** Somewhere sound comes out: one of a node's ports, or, with none given, what stands for the node as a whole. */
export interface Outlet {
  node: string;
  port?: string;
}

export interface GraphDiff {
  addedNodes: GraphNode[];
  removedNodes: GraphNode[];
  paramChanges: { id: string; param: string; value: ParamValues[string] }[];
  /** Modules switched on or off. */
  toggledNodes: GraphNode[];
  addedEdges: GraphEdge[];
  removedEdges: GraphEdge[];
}

export const EMPTY_GRAPH: AudioGraph = { nodes: [], edges: [] };

export function edgeKey(e: GraphEdge): string {
  return `${e.source}:${e.sourceHandle}->${e.target}:${e.targetHandle}`;
}

export function diffGraph(prev: AudioGraph, next: AudioGraph): GraphDiff {
  const prevNodes = new Map(prev.nodes.map((n) => [n.id, n]));
  const nextNodes = new Map(next.nodes.map((n) => [n.id, n]));
  const diff: GraphDiff = { addedNodes: [], removedNodes: [], paramChanges: [], toggledNodes: [], addedEdges: [], removedEdges: [] };
  // A node whose type changed is replaced, which also reconnects its edges.
  const replaced = new Set<string>();

  for (const [id, n] of nextNodes) {
    const old = prevNodes.get(id);
    if (!old) {
      diff.addedNodes.push(n);
    } else if (old.type !== n.type) {
      diff.removedNodes.push(old);
      diff.addedNodes.push(n);
      replaced.add(id);
    } else {
      if (!!old.disabled !== !!n.disabled) diff.toggledNodes.push(n);
      if (old.params === n.params) continue;
      for (const [param, value] of Object.entries(n.params)) {
        if (old.params[param] !== value) diff.paramChanges.push({ id, param, value });
      }
    }
  }
  for (const [id, n] of prevNodes) {
    if (!nextNodes.has(id)) diff.removedNodes.push(n);
  }

  const touchesReplaced = (e: GraphEdge) => replaced.has(e.source) || replaced.has(e.target);
  const prevEdges = new Map(prev.edges.map((e) => [edgeKey(e), e]));
  const nextEdges = new Map(next.edges.map((e) => [edgeKey(e), e]));
  for (const [key, e] of nextEdges) {
    if (!prevEdges.has(key) || touchesReplaced(e)) diff.addedEdges.push(e);
  }
  for (const [key, e] of prevEdges) {
    if (!nextEdges.has(key) || touchesReplaced(e)) diff.removedEdges.push(e);
  }
  return diff;
}

export function findPort(type: string, side: 'inputs' | 'outputs', id: string): PortSpec | undefined {
  return getModule(type)?.[side].find((p) => p.id === id);
}

/** Whether an output port may be wired to an input port: their kinds must match. */
export function canConnect(
  sourceType: string,
  sourceHandle: string,
  targetType: string,
  targetHandle: string,
): boolean {
  const out = findPort(sourceType, 'outputs', sourceHandle);
  const input = findPort(targetType, 'inputs', targetHandle);
  return !!out && !!input && out.kind === input.kind;
}

/** Drops edges that refer to missing nodes or ports, or join mismatched kinds. */
export function validEdges(graph: AudioGraph): AudioGraph {
  const types = new Map(graph.nodes.map((n) => [n.id, n.type]));
  const edges = graph.edges.filter((e) => {
    const s = types.get(e.source);
    const t = types.get(e.target);
    return s !== undefined && t !== undefined && canConnect(s, e.sourceHandle, t, e.targetHandle);
  });
  return edges.length === graph.edges.length ? graph : { ...graph, edges };
}

/**
 * Ranks modules by how far their event (note and trigger) outputs reach:
 * 0 for a module whose events go nowhere, otherwise one more than the
 * highest-ranked module it sends events to. Delivering each event to
 * higher-ranked targets first means a module that controls another (say an
 * arranger choosing a sequencer's pattern) reacts to a clock tick before the
 * module it controls does. Cycles are cut where they're found.
 */
export function eventRanks(graph: AudioGraph): Map<string, number> {
  const types = new Map(graph.nodes.map((n) => [n.id, n.type]));
  const targets = new Map<string, string[]>();
  for (const e of graph.edges) {
    const type = types.get(e.source);
    const kind = type && findPort(type, 'outputs', e.sourceHandle)?.kind;
    if (!kind || kind === 'audio') continue;
    targets.set(e.source, [...(targets.get(e.source) ?? []), e.target]);
  }
  const ranks = new Map<string, number>();
  const visiting = new Set<string>();
  const rank = (id: string): number => {
    const known = ranks.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let r = 0;
    for (const t of targets.get(id) ?? []) r = Math.max(r, 1 + rank(t));
    visiting.delete(id);
    ranks.set(id, r);
    return r;
  };
  for (const n of graph.nodes) rank(n.id);
  return ranks;
}
