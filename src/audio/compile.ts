/**
 * Macros exist only on the canvas. A patch is compiled into one flat graph for
 * the engine: a macro's modules join the rest under ids that start with the
 * macro's own ("macro/module"), and the cables at its sockets are joined to
 * the ones inside. A socket's id is the id of the interface node behind it.
 */
import { edgeKey, findPort, type AudioGraph, type GraphEdge, type GraphNode, type Outlet } from './graph';
import { getModule } from './modules';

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
  /** Which nodes are in each group. Groups change nothing in the graph, but can be listened to. */
  groups?: Record<string, string[]>;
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
  const monitors: Record<string, Outlet[]> = {};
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
      if (main) monitors[id] = [{ node: insideId(id, main) }];
      add(n.patch, `${id}/`, !!n.disabled, silent || !!n.disabled);
    }
    for (const [group, members] of Object.entries(p.groups ?? {})) {
      monitors[prefix + group] = outletsOf(p, new Set(members)).map((o) => ({ ...o, node: prefix + o.node }));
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
 * Where sound comes out of some of a patch's nodes, taken together: every port
 * with an audio cable to a node that isn't one of them, and every way out of
 * the patch itself among them. Cables that only turn a knob outside don't
 * count. If nothing leaves, it's whatever is left unplugged, as for a macro's
 * sockets (see makeMacro.ts).
 */
export function outletsOf(patch: Patch, members: ReadonlySet<string>): Outlet[] {
  const nodes = new Map(patch.nodes.map((n) => [n.id, n]));
  const isSound = ({ source, sourceHandle }: GraphEdge) => {
    const n = nodes.get(source);
    return n?.patch ? !!n.patch.audioOuts?.includes(sourceHandle) : !!n && findPort(n.type, 'outputs', sourceHandle)?.kind === 'audio';
  };
  const isHeard = ({ target, targetHandle }: GraphEdge) => {
    const n = nodes.get(target);
    if (n?.patch) return n.patch.nodes.some((inner) => inner.id === targetHandle && inner.type === 'audioIn');
    const port = n && findPort(n.type, 'inputs', targetHandle);
    return !!port && !port.modulation;
  };
  const outlet = (id: string, port: string): Outlet => (nodes.get(id)?.patch ? { node: insideId(id, port) } : { node: id, port });

  const sounding = patch.edges.filter((e) => members.has(e.source) && isSound(e));
  const leaving = sounding.filter((e) => !members.has(e.target) && isHeard(e)).map((e) => outlet(e.source, e.sourceHandle));
  const ends = [...members].filter((id) => ['output', 'audioOut'].includes(nodes.get(id)?.type ?? '')).map((node) => ({ node }));
  const found = [...leaving, ...ends];
  if (!found.length) {
    const plugged = new Set(sounding.map((e) => e.source));
    for (const id of members) {
      const n = nodes.get(id);
      const def = n && getModule(n.type);
      if (!n || plugged.has(id) || def?.category === 'modulator') continue;
      const main = n.patch ? n.patch.audioOuts?.[0] : def?.outputs.find((p) => p.kind === 'audio')?.id;
      if (main) found.push(outlet(id, main));
    }
  }
  return [...new Map(found.map((o) => [JSON.stringify(o), o])).values()];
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
