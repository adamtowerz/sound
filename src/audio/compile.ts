/**
 * Macros exist only on the canvas. A patch is compiled into one flat graph for
 * the engine: a macro's modules join the rest under ids that start with the
 * macro's own ("macro/module"), and the cables at its sockets are joined to
 * the ones inside. A socket's id is the id of the interface node behind it.
 */
import { edgeKey, type AudioGraph, type GraphEdge, type GraphNode } from './graph';

export const MACRO = 'macro';

export interface PatchNode extends GraphNode {
  /** What's inside, if it's a macro. */
  patch?: Patch;
}

export interface Patch {
  nodes: PatchNode[];
  edges: GraphEdge[];
  /** Ids of the audio outputs on its interface, top to bottom. */
  audioOuts?: string[];
  /** While it's disabled: which input socket each output gets its signal from. The rest go quiet. */
  bypass?: Record<string, string>;
}

/** The engine's id for a node inside a macro. */
export const insideId = (macro: string, id: string) => `${macro}/${id}`;

/** Interface nodes that notes and ticks are routed straight past. */
const EVENT_PASSAGES = new Set(['notesIn', 'clockIn', 'notesOut', 'clockOut']);
const EVENT_OUTS = new Set(['notesOut', 'clockOut']);
/** Interface nodes that carry nothing unless something is plugged into them. */
const AUDIO_PASSAGES = new Set(['audioIn', 'macroOut']);

export function compile(patch: Patch): AudioGraph {
  const nodes: GraphNode[] = [];
  const monitors: Record<string, string> = {};
  let edges: GraphEdge[] = [];

  /**
   * `disabled`: this patch is a disabled macro's. Its insides keep running, so
   * they're in step when it comes back; it's switched at its outputs.
   * `silent`: so is it, or one it's inside, so nothing in it may be heard.
   */
  const add = (p: Patch, prefix: string, disabled: boolean, silent: boolean) => {
    const typeOf = new Map(p.nodes.map((n) => [n.id, n.type]));
    const macros = new Set<string>();
    for (const n of p.nodes) {
      const id = prefix + n.id;
      if (!n.patch) {
        const isOut = n.type === 'audioOut';
        const off = !!n.disabled || (disabled && isOut) || (silent && n.type === 'output');
        nodes.push({ id, type: isOut ? 'macroOut' : n.type, params: n.params, ...(off && { disabled: true }) });
        continue;
      }
      macros.add(n.id);
      const [main] = n.patch.audioOuts ?? [];
      if (main) monitors[id] = insideId(id, main);
      add(n.patch, `${id}/`, !!n.disabled, silent || !!n.disabled);
    }
    for (const e of p.edges) {
      if (disabled && EVENT_OUTS.has(typeOf.get(e.target) ?? '')) continue;
      const from = macros.has(e.source) ? { source: insideId(e.source, e.sourceHandle), sourceHandle: 'out' } : e;
      const to = macros.has(e.target) ? { target: insideId(e.target, e.targetHandle), targetHandle: 'in' } : e;
      edges.push({ source: prefix + from.source, sourceHandle: from.sourceHandle, target: prefix + to.target, targetHandle: to.targetHandle });
    }
    for (const [out, input] of Object.entries(p.bypass ?? {})) {
      const through = { source: prefix + input, sourceHandle: 'out', target: prefix + out };
      // Sound is always ready to go through, so the engine can fade over to it; events are only routed when they should be.
      if (typeOf.get(out) === 'audioOut') edges.push({ ...through, targetHandle: 'through' });
      else if (disabled) edges.push({ ...through, targetHandle: 'in' });
    }
  };
  add(patch, '', false, false);

  const types = new Map(nodes.map((n) => [n.id, n.type]));
  edges = joinEvents(edges, (id) => EVENT_PASSAGES.has(types.get(id) ?? ''));
  const off = new Set(nodes.flatMap((n) => (n.disabled ? [n.id] : [])));
  edges = dropSilent(edges, (id) => AUDIO_PASSAGES.has(types.get(id) ?? ''), (e) => (e.targetHandle === 'through') === off.has(e.target));
  return { nodes, edges: [...new Map(edges.map((e) => [edgeKey(e), e])).values()], monitors };
}

/**
 * Wires every source of notes or ticks directly to where they end up, however
 * many interface nodes are on the way, so they arrive in the same order as if
 * the macro weren't there. The interface nodes still hear them, for their lights.
 */
function joinEvents(edges: GraphEdge[], passes: (id: string) => boolean): GraphEdge[] {
  const leaving = new Map<string, GraphEdge[]>();
  for (const e of edges) if (passes(e.source)) leaving.set(e.source, [...(leaving.get(e.source) ?? []), e]);
  if (!leaving.size && !edges.some((e) => passes(e.target))) return edges;
  const joined: GraphEdge[] = [];
  const follow = (from: GraphEdge, to: GraphEdge, seen: ReadonlySet<string>) => {
    joined.push({ source: from.source, sourceHandle: from.sourceHandle, target: to.target, targetHandle: to.targetHandle });
    if (!passes(to.target) || seen.has(to.target)) return;
    for (const next of leaving.get(to.target) ?? []) follow(from, next, new Set([...seen, to.target]));
  };
  for (const e of edges) if (!passes(e.source)) follow(e, e, new Set());
  return joined;
}

/**
 * An audio socket with nothing plugged in shouldn't count as a cable to what's
 * behind it: a Compressor would take it for a (silent) sidechain. `carries`
 * says whether an edge into a socket is the one it's listening to.
 */
function dropSilent(edges: GraphEdge[], passes: (id: string) => boolean, carries: (e: GraphEdge) => boolean): GraphEdge[] {
  for (;;) {
    const fed = new Set(edges.filter((e) => !passes(e.target) || carries(e)).map((e) => e.target));
    const kept = edges.filter((e) => !passes(e.source) || fed.has(e.source));
    if (kept.length === edges.length) return edges;
    edges = kept;
  }
}
