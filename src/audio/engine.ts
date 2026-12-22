/**
 * Owns the AudioContext and keeps a live Web Audio graph in step with the
 * patch the user edits. The UI never touches Web Audio nodes directly: it
 * hands the engine a new AudioGraph and the engine applies the difference.
 */
import { insideId } from './compile';
import { diffGraph, EMPTY_GRAPH, eventRanks, findPort, validEdges, type AudioGraph, type GraphEdge, type GraphNode } from './graph';
import { getModule } from './modules';
import { depthSpan } from './patchable';
import type { ModuleDefinition, ModuleEvent, ModuleInstance, ModuleStatus, NumberParamSpec, ParamValues, PitchReading, PortSpec } from './types';
import { glide, num, withDefaults } from './util';
import { WORKLET_URLS } from './worklets';

export type EngineStatus = 'idle' | 'starting' | 'running' | 'suspended' | 'error';

interface LiveModule {
  node: GraphNode;
  instance: ModuleInstance;
  /** Taps for scopes, by output port id ('' is what stands for the module as a whole); created on demand. */
  analysers: Record<string, AnalyserNode>;
  /** Generic parameter inputs (see patchable.ts), by port id. */
  paramInputs: Record<string, ParamInput>;
}

/**
 * A cable into a parameter: its signal is scaled by the depth, then either
 * summed into the parameter's AudioParam, or (for parameters without one)
 * sampled at control rate and applied through setParam.
 */
interface ParamInput {
  port: PortSpec;
  param: NumberParamSpec;
  depth: GainNode;
  /** Present for control-rate parameters. */
  sampler?: AnalyserNode;
  /** The value last passed to setParam by the sampler. */
  applied?: number;
}

/** How often control-rate parameters follow their cables. */
const CONTROL_RATE_MS = 10;

interface Route {
  target: string;
  port: string;
  /** Notes sent down this wire and not yet ended, so unplugging it can end them. */
  held: Set<number>;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private modules = new Map<string, LiveModule>();
  /** What's actually built, versus `wanted`, the latest graph from the UI. */
  private built: AudioGraph = EMPTY_GRAPH;
  private wanted: AudioGraph = EMPTY_GRAPH;
  /**
   * Event routing (note and trigger wires): `${node}:${port}` to the inputs it
   * feeds, upstream modules first (see eventRanks).
   */
  private eventRoutes = new Map<string, Route[]>();
  /** Recent events per `${node}:${port}` input, for gate lights. Events can be scheduled ahead. */
  private gateEvents = new Map<string, ModuleEvent[]>();
  /** Which inputs of each module have a wire, as last told to the module. */
  private patched = new Map<string, string>();

  private masterBus!: GainNode;
  /** Mutes the main mix while a node is being previewed. */
  private masterDuck!: GainNode;
  private previewBus!: GainNode;
  private masterAnalyser: AnalyserNode | null = null;

  private previewId: string | null = null;
  private previewTap: AudioNode | null = null;
  /** The built node being listened to: for a macro, one of those inside it. */
  private previewNode: string | undefined;

  private sampleBuffer = new Float32Array(32);

  private _status: EngineStatus = 'idle';
  private listeners = new Set<() => void>();

  get status() {
    return this._status;
  }

  /** The node currently heard through the preview bus, if any. */
  get previewing() {
    return this.previewTap ? this.previewId : null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setStatus(status: EngineStatus) {
    this._status = status;
    for (const l of this.listeners) l();
  }

  /** Must be called from a user gesture: browsers block audio until then. */
  async start() {
    if (this.ctx) {
      await this.ctx.resume();
      this.setStatus('running');
      return;
    }
    this.setStatus('starting');
    try {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      await Promise.all(WORKLET_URLS.map((url) => ctx.audioWorklet.addModule(url)));

      this.masterBus = new GainNode(ctx);
      this.masterDuck = new GainNode(ctx);
      this.previewBus = new GainNode(ctx);
      // A brick-wall-ish limiter protects ears and speakers from runaway patches.
      const limiter = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.1 });
      this.masterAnalyser = new AnalyserNode(ctx, { fftSize: 2048 });

      this.masterBus.connect(this.masterAnalyser);
      this.masterBus.connect(this.masterDuck).connect(limiter);
      this.previewBus.connect(limiter);
      limiter.connect(ctx.destination);

      ctx.onstatechange = () => this.setStatus(ctx.state === 'running' ? 'running' : 'suspended');
      this.ctx = ctx;
      // The engine lives as long as the page, so this timer is never cleared.
      setInterval(() => this.followControlRateCables(), CONTROL_RATE_MS);
      this.apply();
      this.updatePreview();
      this.setStatus(ctx.state === 'running' ? 'running' : 'suspended');
    } catch (err) {
      console.error('Audio engine failed to start', err);
      this.setStatus('error');
    }
  }

  async suspend() {
    await this.ctx?.suspend();
  }

  now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Brings the audio graph in line with `graph`. Cheap when nothing changed. */
  sync(graph: AudioGraph) {
    this.wanted = validEdges(graph);
    if (this.ctx) this.apply();
  }

  /** Solo a node: hear what it produces instead of the main mix. */
  setPreview(nodeId: string | null) {
    if (nodeId === this.previewId) return;
    this.previewId = nodeId;
    if (this.ctx) this.updatePreview();
  }

  /** Sends a note event out of a node's port, e.g. from the on-screen keyboard. */
  emit(nodeId: string, port: string, event: ModuleEvent) {
    for (const route of this.eventRoutes.get(`${nodeId}:${port}`) ?? []) this.deliver(route, event);
  }

  private deliver(route: Route, event: ModuleEvent) {
    if (event.type === 'noteOn') route.held.add(event.note);
    else if (event.type === 'noteOff') route.held.delete(event.note);
    this.modules.get(route.target)?.instance.onEvent?.(route.port, event);
    const key = `${route.target}:${route.port}`;
    const events = this.gateEvents.get(key) ?? [];
    events.push(event);
    // Long enough that a note held under a busy melody is still on record.
    if (events.length > 128) events.splice(0, events.length - 128);
    this.gateEvents.set(key, events);
  }

  /**
   * Whether an event input is lit, as of the audio clock: a note input while a
   * note is held, a trigger input briefly after each trigger.
   */
  isGateOpen(nodeId: string, port: string): boolean {
    // A macro's socket is the interface node behind it.
    const events = this.gateEvents.get(this.modules.has(nodeId) ? `${nodeId}:${port}` : `${insideId(nodeId, port)}:in`);
    if (!events) return false;
    const now = this.now();
    let held = 0;
    for (const e of events) {
      if (e.time > now) continue;
      if (e.type === 'trigger' || e.type === 'reset') held = now - e.time < 0.05 ? 1 : 0;
      else if (e.type === 'stop') continue;
      else held = e.type === 'noteOn' ? held + 1 : Math.max(0, held - 1);
    }
    return held > 0;
  }

  /**
   * An analyser showing what a module produces, or what comes out of one of its
   * ports. Output modules show the main mix. Null before the engine starts.
   * For a macro, that's what its first audio output, or the given one, puts out.
   */
  getAnalyser(nodeId: string, portId?: string): AnalyserNode | null {
    if (!this.modules.has(nodeId)) {
      const inside = portId === undefined ? this.built.monitors?.[nodeId] : insideId(nodeId, portId);
      return inside && this.modules.has(inside) ? this.getAnalyser(inside) : null;
    }
    const live = this.modules.get(nodeId);
    if (!this.ctx || !live) return null;
    const def = getModule(live.node.type);
    if (def?.category === 'output') return this.masterAnalyser;
    const main = monitorOf(live);
    const out = portId === undefined ? main : live.instance.outputs[portId];
    if (!out) return null;
    const key = out === main ? '' : portId!;
    if (!live.analysers[key]) out.connect((live.analysers[key] = new AnalyserNode(this.ctx, { fftSize: 2048 })));
    return live.analysers[key];
  }

  command(nodeId: string, name: string) {
    this.modules.get(nodeId)?.instance.command?.(name);
  }

  getStatus(nodeId: string): ModuleStatus | undefined {
    return this.modules.get(nodeId)?.instance.getStatus?.();
  }

  /** Where a module's pitch has been, if it has one. Null before the engine starts. */
  getPitch(nodeId: string, since: number): PitchReading | null {
    return this.modules.get(nodeId)?.instance.getPitch?.(since) ?? null;
  }

  private apply() {
    const ctx = this.ctx!;
    const diff = diffGraph(this.built, this.wanted);

    for (const e of diff.removedEdges) this.connect(e, false);
    for (const n of diff.removedNodes) {
      if (n.id === this.previewNode) this.clearPreviewTap();
      const live = this.modules.get(n.id);
      live?.instance.dispose();
      for (const a of Object.values(live?.analysers ?? {})) a.disconnect();
      for (const input of Object.values(live?.paramInputs ?? {})) {
        input.depth.disconnect();
        input.sampler?.disconnect();
      }
      this.modules.delete(n.id);
      this.patched.delete(n.id);
    }
    for (const n of diff.addedNodes) {
      const def = getModule(n.type);
      if (!def) {
        console.warn(`Unknown module type "${n.type}"`);
        continue;
      }
      const instance = def.create(
        {
          ctx,
          destination: this.masterBus,
          emit: (port, event) => this.emit(n.id, port, event),
        },
        withDefaults(def, n.params),
      );
      this.modules.set(n.id, { node: n, instance, analysers: {}, paramInputs: createParamInputs(ctx, def, instance, withDefaults(def, n.params)) });
    }
    for (const c of diff.paramChanges) {
      const live = this.modules.get(c.id);
      live?.instance.setParam(c.param, c.value);
      for (const input of Object.values(live?.paramInputs ?? {})) {
        if (input.port.depthParam === c.param) glide(input.depth.gain, depthSpan(input.port, input.param, num(c.value)), ctx);
        // A new base value: let the sampler re-apply base + cable.
        if (input.param.id === c.param) input.applied = undefined;
      }
    }
    for (const e of diff.addedEdges) this.connect(e, true);

    for (const n of this.wanted.nodes) {
      const live = this.modules.get(n.id);
      if (live) live.node = n;
    }
    this.built = this.wanted;
    this.rebuildEventRoutes();
    this.updatePatched();
    const touched = (n: GraphNode) => n.id === this.previewNode;
    if (this.previewNode !== this.findPreviewNode() || diff.addedNodes.some(touched) || diff.removedNodes.some(touched)) this.updatePreview();
  }

  /** Applies base value + cable to parameters that have no AudioParam. */
  private followControlRateCables() {
    const buf = this.sampleBuffer;
    for (const live of this.modules.values()) {
      for (const input of Object.values(live.paramInputs)) {
        if (!input.sampler) continue;
        input.sampler.getFloatTimeDomainData(buf);
        const { param } = input;
        const base = num(live.node.params[param.id] ?? param.default);
        const value = Math.min(param.max, Math.max(param.min, base + buf[buf.length - 1]));
        if (input.applied !== undefined && Math.abs(value - input.applied) <= (param.max - param.min) * 1e-4) continue;
        input.applied = value;
        live.instance.setParam(param.id, value);
      }
    }
  }

  private connect(e: GraphEdge, on: boolean) {
    const from = this.modules.get(e.source);
    const to = this.modules.get(e.target);
    if (!from || !to) return;
    if (findPort(from.node.type, 'outputs', e.sourceHandle)?.kind !== 'audio') return; // event edges are routed, not wired
    const out = from.instance.outputs[e.sourceHandle];
    const input = to.instance.inputs[e.targetHandle] ?? to.paramInputs[e.targetHandle]?.depth;
    if (!out || !input) return;
    if (on) {
      out.connect(input);
    } else {
      try {
        out.disconnect(input);
      } catch {
        // Already disconnected, e.g. the target was disposed first.
      }
    }
  }

  private rebuildEventRoutes() {
    const wire = (source: string, r: Route) => `${source}->${r.target}:${r.port}`;
    const before = new Map([...this.eventRoutes].flatMap(([source, routes]) => routes.map((r) => [wire(source, r), r] as const)));
    this.eventRoutes.clear();
    const ranks = eventRanks(this.built);
    for (const e of this.built.edges) {
      const source = this.modules.get(e.source);
      const kind = source && findPort(source.node.type, 'outputs', e.sourceHandle)?.kind;
      if (!kind || kind === 'audio') continue;
      const key = `${e.source}:${e.sourceHandle}`;
      const routes = this.eventRoutes.get(key) ?? [];
      const route: Route = { target: e.target, port: e.targetHandle, held: new Set() };
      const id = wire(key, route);
      route.held = before.get(id)?.held ?? route.held;
      before.delete(id);
      routes.push(route);
      this.eventRoutes.set(key, routes);
    }
    // Wires that are gone take their held notes with them.
    for (const route of before.values()) {
      for (const note of [...route.held]) this.deliver(route, { type: 'noteOff', note, time: this.now() });
    }
    for (const routes of this.eventRoutes.values()) routes.sort((a, b) => (ranks.get(b.target) ?? 0) - (ranks.get(a.target) ?? 0));
  }

  /** Tells modules which of their inputs are wired, when that changes. */
  private updatePatched() {
    const inputs = new Map<string, Set<string>>();
    for (const e of this.built.edges) {
      if (!inputs.has(e.target)) inputs.set(e.target, new Set());
      inputs.get(e.target)!.add(e.targetHandle);
    }
    for (const [id, live] of this.modules) {
      const ports = inputs.get(id) ?? new Set<string>();
      const key = [...ports].sort().join(',');
      if (this.patched.get(id) === key) continue;
      this.patched.set(id, key);
      live.instance.setPatched?.(ports);
    }
  }

  private findPreviewNode(): string | undefined {
    return this.previewId ? (this.built.monitors?.[this.previewId] ?? this.previewId) : undefined;
  }

  private updatePreview() {
    const ctx = this.ctx!;
    this.clearPreviewTap();
    this.previewNode = this.findPreviewNode();
    const live = this.previewNode ? this.modules.get(this.previewNode) : undefined;
    const tap = live && monitorOf(live);
    if (tap) {
      tap.connect(this.previewBus);
      this.previewTap = tap;
    }
    // Output nodes and nodes without audio (e.g. Keys) leave the main mix playing.
    this.masterDuck.gain.setTargetAtTime(tap ? 0 : 1, ctx.currentTime, 0.01);
    for (const l of this.listeners) l();
  }

  private clearPreviewTap() {
    if (!this.previewTap) return;
    try {
      this.previewTap.disconnect(this.previewBus);
    } catch {
      // Already gone.
    }
    this.previewTap = null;
  }
}

export const engine = new AudioEngine();

/** The node that stands for a module as a whole, if it makes any audio. */
function monitorOf({ node, instance }: LiveModule): AudioNode | undefined {
  const port = getModule(node.type)?.outputs.find((p) => p.kind === 'audio');
  return instance.monitor ?? (port && instance.outputs[port.id]);
}

function createParamInputs(ctx: AudioContext, def: ModuleDefinition, instance: ModuleInstance, params: ParamValues) {
  const inputs: Record<string, ParamInput> = {};
  for (const port of def.inputs) {
    if (!port.modulation || !port.param || !port.depthParam || port.id in instance.inputs) continue;
    const param = def.params.find((p) => p.id === port.param);
    if (param?.type !== 'number') continue;
    const depth = new GainNode(ctx, { gain: depthSpan(port, param, num(params[port.depthParam])) });
    const target = instance.audioParams?.[param.id];
    let sampler: AnalyserNode | undefined;
    if (target) {
      depth.connect(target);
    } else {
      sampler = new AnalyserNode(ctx, { fftSize: 32 });
      depth.connect(sampler);
    }
    inputs[port.id] = { port, param, depth, sampler };
  }
  return inputs;
}
