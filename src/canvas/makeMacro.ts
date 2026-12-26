/** Turning selected modules into a macro, working out its sockets from the cables that cross its edge. */
import { createShapeId, type Editor, type TLBinding, type TLShape, type TLShapeId } from 'tldraw';
import { insideId, MACRO } from '../audio/compile';
import { getModule } from '../audio/modules';
import type { PortKind, PortSpec } from '../audio/types';
import { audioFocus } from './audioFocus';
import { groupName } from './groupLook';
import { selectedModules } from './groups';
import { arrange, describeModule, moduleRecord, wireRecords, type MacroContent } from './macros';
import type { ModuleShape } from './ModuleShapeUtil';
import { nodeIdOf } from './scope';
import { bindWire, getBindingPagePoint, getWireBindings, type WireBinding } from './WireBindingUtil';

type Side = 'in' | 'out';

/** A socket to be made: the ports inside it joins, and the cables outside that will plug into it. */
interface Socket {
  ports: Map<string, { shape: ModuleShape; spec: PortSpec; y: number }>;
  wires: Map<string, TLShapeId>;
}

/** Selected modules that can go into a macro, counting those in groups. Interface nodes belong to the macro they're in. */
export function macroCandidates(editor: Editor): ModuleShape[] {
  return selectedModules(editor).filter((s) => describeModule(s).def?.category !== 'interface');
}

const GAP = 190;
const SPACING = 120;

export function makeMacro(editor: Editor, modules = macroCandidates(editor)): TLShapeId | null {
  if (!modules.length) return null;
  const inside = new Map(modules.map((s) => [s.id, s]));
  const wires = new Set(modules.flatMap((s) => editor.getBindingsToShape(s.id, 'wire').map((b) => b.fromId)));
  const specOf = (b: WireBinding) => describeModule(inside.get(b.toId)!).def?.[b.props.terminal === 'start' ? 'outputs' : 'inputs'].find((p) => p.id === b.props.portId);

  const kept: TLShapeId[] = [];
  /** For each port with cables from outside: what's at their other ends, and which cable goes to each. */
  const crossing: Record<Side, Map<string, { own: WireBinding; others: Map<string, TLShapeId> }>> = { in: new Map(), out: new Map() };
  for (const id of wires) {
    const { start, end } = getWireBindings(editor, id);
    if (!start || !end) continue;
    if (inside.has(start.toId) && inside.has(end.toId)) {
      kept.push(id);
      continue;
    }
    const side: Side = inside.has(end.toId) ? 'in' : 'out';
    const [own, other] = side === 'in' ? [end, start] : [start, end];
    const key = `${own.toId} ${own.props.portId}`;
    if (!crossing[side].has(key)) crossing[side].set(key, { own, others: new Map() });
    crossing[side].get(key)!.others.set(`${other.toId} ${other.props.portId}`, id);
  }

  const bounds = editor.getShapesPageBounds(modules.map((s) => s.id))!;
  // Taken out of any groups they're in.
  const onPage = (s: TLShape): TLShape => {
    const { x, y } = editor.getShapePageTransform(s).point();
    return { ...s, x, y };
  };
  const shapes: TLShape[] = modules.map(onPage);
  const bindings: TLBinding[] = [];
  const plugs: { wire: TLShapeId; portId: string; terminal: 'start' | 'end' }[] = [];

  for (const side of ['in', 'out'] as const) {
    // Ports joined to exactly the same things outside can share one socket: the
    // fewest that sound the same.
    const sockets = new Map<string, Socket>();
    for (const [key, { own, others }] of crossing[side]) {
      const spec = specOf(own);
      if (!spec) continue;
      const group = `${socketType(side, spec)} ${[...others.keys()].sort().join(' | ')}`;
      const socket = sockets.get(group) ?? { ports: new Map(), wires: others };
      socket.ports.set(key, { shape: inside.get(own.toId)!, spec, y: getBindingPagePoint(editor, own)?.y ?? 0 });
      sockets.set(group, socket);
    }
    const found = sockets.size ? [...sockets.values()] : looseEnds(editor, modules, side);

    const y = (s: Socket) => [...s.ports.values()].reduce((sum, p) => sum + p.y, 0) / s.ports.size;
    const names = new Set<string>();
    let next = -Infinity;
    for (const socket of found.sort((a, b) => y(a) - y(b))) {
      const ports = [...socket.ports.values()];
      const id = createShapeId();
      const type = socketType(side, ports[0].spec);
      // Interface nodes are in the order of what they join, which makes that the order of the sockets.
      next = Math.max(y(socket) - 40, next + SPACING);
      shapes.push(moduleRecord(id, type, side === 'in' ? bounds.minX - GAP - describeType(type).width : bounds.maxX + GAP, next, { name: unique(nameFor(ports, side, found.length > 1), names) }));
      for (const { shape, spec } of ports) {
        const wire = side === 'in' ? wireRecords(createShapeId(), id, 'out', shape.id, spec.id) : wireRecords(createShapeId(), shape.id, spec.id, id, 'in');
        shapes.push(wire.shape);
        bindings.push(...wire.bindings);
      }
      for (const wire of socket.wires.values()) plugs.push({ wire, portId: id, terminal: side === 'in' ? 'end' : 'start' });
    }
  }

  // Cables between the modules come along, and clips that hold only those.
  const clips = new Set(kept.flatMap((id) => editor.getBindingsFromShape(id, 'clip').map((b) => b.toId)));
  const held = [...clips].filter((clip) => editor.getBindingsToShape(clip, 'clip').every((b) => kept.includes(b.fromId)));
  for (const id of [...kept, ...held]) shapes.push(onPage(editor.getShape(id)!));
  for (const id of kept) {
    bindings.push(...editor.getBindingsFromShape(id, 'wire'), ...editor.getBindingsFromShape(id, 'clip').filter((b) => held.includes(b.toId)));
  }

  // A named group turned into a macro passes its name on.
  const chosen = editor.getOnlySelectedShape();
  const name = (chosen?.type === 'group' && groupName(chosen)) || 'Macro';
  const macro: MacroContent = { name, shapes: arrange(shapes), bindings };
  const id = createShapeId();
  editor.markHistoryStoppingPoint('make macro');
  editor.run(() => {
    const props = { moduleType: MACRO, params: {}, macro };
    const { width, height } = describeModule({ props } as ModuleShape).layout;
    editor.createShape({ id, type: 'module', ...freeSpot(editor, inside, bounds.center, width, height), props });
    for (const { wire, portId, terminal } of plugs) bindWire(editor, wire, id, { portId, terminal });
    // Audio focus goes along with its module (or with the macro it's in, if that goes in), or from the group to the macro it becomes.
    const focus = audioFocus.get();
    const moved = focus && modules.map((s) => nodeIdOf(editor, s.id)).find((n) => focus === n || focus.startsWith(insideId(n, '')));
    if (chosen?.type === 'group' && focus === nodeIdOf(editor, chosen.id)) audioFocus.set(nodeIdOf(editor, id));
    else if (moved) audioFocus.set(insideId(nodeIdOf(editor, id), focus.slice(nodeIdOf(editor, '' as TLShapeId).length)));
    // Takes the cables still attached to them too: those inside, and spares now sharing a socket.
    editor.deleteShapes([...modules.map((s) => s.id), ...held]);
    editor.select(id);
  });
  return id;
}

/** The nearest place to `center` that covers no other module: those left out may sit among the ones going in. */
function freeSpot(editor: Editor, inside: ReadonlyMap<TLShapeId, unknown>, center: { x: number; y: number }, width: number, height: number): { x: number; y: number } {
  const margin = 30;
  const others = editor.getCurrentPageShapes().flatMap((s) => (s.type === 'module' && !inside.has(s.id) ? [editor.getShapePageBounds(s)!] : []));
  const free = (x: number, y: number) => others.every((b) => x + width + margin <= b.minX || b.maxX + margin <= x || y + height + margin <= b.minY || b.maxY + margin <= y);
  const start = { x: center.x - width / 2, y: center.y - height / 2 };
  const step = 40;
  // Outwards in rings; each ring's spots in order of distance.
  for (let ring = 0; ring <= 60; ring++) {
    const spots: { x: number; y: number }[] = [];
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j += Math.abs(i) === ring ? 1 : 2 * ring) spots.push({ x: i * step, y: j * step });
    }
    const spot = spots.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)).find((o) => free(start.x + o.x, start.y + o.y));
    if (spot) return { x: start.x + spot.x, y: start.y + spot.y };
  }
  return start;
}

const describeType = (type: string) => describeModule({ props: { moduleType: type, params: {} } } as ModuleShape).layout;

function socketType(side: Side, spec: PortSpec): string {
  if (side === 'in' && spec.modulation) return 'controlIn';
  const kinds: Record<PortKind, string> = { audio: 'audio', note: 'notes', trigger: 'clock' };
  return `${kinds[spec.kind]}${side === 'in' ? 'In' : 'Out'}`;
}

/**
 * With no cables crossing on this side, the macro would have no way in (or
 * out). Then it's the main port of each module that has nothing plugged in there.
 */
function looseEnds(editor: Editor, modules: ModuleShape[], side: Side): Socket[] {
  return modules.flatMap((shape) => {
    const { def, layout } = describeModule(shape);
    const ports = side === 'in' ? def?.inputs.filter((p) => !p.param) : def?.outputs;
    if (!ports?.length) return [];
    const used = editor.getBindingsToShape(shape.id, 'wire').some((b) => ports.some((p) => p.id === b.props.portId) && b.props.terminal === (side === 'in' ? 'end' : 'start'));
    if (used) return [];
    const y = editor.getShapePageTransform(shape).applyToPoint(layout.ports[ports[0].id]).y;
    return [{ ports: new Map([['', { shape, spec: ports[0], y }]]), wires: new Map() }];
  });
}

/** Named after the port it joins, if they agree; otherwise after what it carries. Among several, a plain "Out" says little, so it's the module's name. */
function nameFor(ports: { shape: ModuleShape; spec: PortSpec }[], side: Side, several: boolean): string {
  const labels = new Set(ports.map(({ shape, spec }) => {
    const param = spec.modulation && describeModule(shape).def?.params.find((p) => p.id === spec.param);
    if (several && spec.label === 'Out') return describeModule(shape).def!.label;
    return (param && 'label' in param && param.label) || (spec.kind === 'note' ? 'Notes' : spec.label);
  }));
  if (labels.size === 1) return [...labels][0];
  const type = socketType(side, ports[0].spec);
  return String(getModule(type)!.params.find((p) => p.id === 'name')!.default);
}

function unique(name: string, taken: Set<string>): string {
  let result = name;
  for (let n = 2; taken.has(result); n++) result = `${name} ${n}`;
  taken.add(result);
  return result;
}

