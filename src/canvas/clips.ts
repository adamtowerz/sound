/**
 * Clips hold cables together so a run of them can be routed as one. A cable is
 * bound to each clip it runs through; the audio engine never sees them.
 */
import { BindingUtil, createComputedCache, createShapeId, EditorAtom, T, type Editor, type TLBinding, type TLShape, type TLShapeId, type VecLike } from 'tldraw';
import { cablePath, cableSegments, clipFlow, nearestOn, ribbonSegments, slotAnchor, slotOrder, type Anchor, type ClipAxis, type Pass, type Point, type Segment } from './cable';
import type { ClipShape } from './ClipShapeUtil';
import { getBindingPagePoint, getWireBindings } from './WireBindingUtil';
import type { WireShape } from './WireShapeUtil';

declare module 'tldraw' {
  export interface TLGlobalBindingPropsMap {
    clip: { order: number };
  }
}

/** Runs a wire (`fromId`) through a clip (`toId`). `order` places the clip among the others along that wire. */
export type ClipBinding = TLBinding<'clip'>;

export class ClipBindingUtil extends BindingUtil<ClipBinding> {
  static override type = 'clip' as const;
  static override props = { order: T.number };

  override getDefaultProps() {
    return { order: 0 };
  }
  // Without the clip a wire just runs straight on, so there's nothing to do
  // when one is deleted. Clips left holding nothing are removed by tidyClips.
}

/** A cable being pulled by its middle: it bends to `point`, and joins `clipId` if let go there. */
export const pulledWire = new EditorAtom<{ wireId: TLShapeId; point: Point; clipId: TLShapeId | null } | null>('pulled wire', () => null);

const isClip = (shape: TLShape | undefined): shape is ClipShape => shape?.type === 'clip';
const isWire = (shape: TLShape | undefined): shape is WireShape => shape?.type === 'wire';

const wireClips = createComputedCache('wire clips', (editor: Editor, wire: TLShape) => [...editor.getBindingsFromShape(wire.id, 'clip')].sort((a, b) => a.props.order - b.props.order), {
  areRecordsEqual: (a, b) => a.id === b.id,
  areResultsEqual: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
});

/** Where a clip is on the page; it may be in a group. */
const clipPoint = (editor: Editor, clip: TLShapeId): Point => editor.getShapePageTransform(clip).point().toJson();

/** The clips a wire runs through, from its source to its destination. */
export function getWireClips(editor: Editor, wire: TLShapeId): ClipBinding[] {
  return wireClips.get(editor, wire) ?? [];
}

/** A wire's two ends on the page: its ports, or its loose ends while they're dragged. */
export function getWireEnds(editor: Editor, wireId: TLShapeId): { source: Point; destination: Point } | null {
  const wire = editor.getShape(wireId);
  if (!isWire(wire)) return null;
  const { start, end } = getWireBindings(editor, wireId);
  const loose = (p: VecLike) => editor.getShapePageTransform(wire).applyToPoint(p);
  return {
    source: (start && getBindingPagePoint(editor, start)) ?? loose(wire.props.start),
    destination: (end && getBindingPagePoint(editor, end)) ?? loose(wire.props.end),
  };
}

const clipSlots = createComputedCache(
  'clip slots',
  (editor: Editor, shape: TLShape) => {
    if (!isClip(shape)) return [];
    const members = editor.getBindingsToShape(shape.id, 'clip').flatMap((b) => {
      const ends = getWireEnds(editor, b.fromId);
      return ends ? [{ id: b.fromId as string, ...ends }] : [];
    });
    return slotOrder(members, clipPoint(editor, shape.id), shape.props.axis) as TLShapeId[];
  },
  { areResultsEqual: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]) },
);

/** The wires in a clip, in the order they sit in it. */
export function getClipWires(editor: Editor, clip: TLShapeId): TLShapeId[] {
  return clipSlots.get(editor, clip) ?? [];
}

/** Everything a wire passes through, on the page: its source port, its clips, its destination port. */
function getWirePoints(editor: Editor, wireId: TLShapeId): Point[] {
  const ends = getWireEnds(editor, wireId);
  if (!ends) return [];
  return [ends.source, ...getWireClips(editor, wireId).flatMap((b) => (editor.getShape(b.toId) ? [clipPoint(editor, b.toId)] : [])), ends.destination];
}

const clipFlows = createComputedCache('clip flow', (editor: Editor, shape: TLShape) => {
  if (!isClip(shape)) return 1;
  const passes = getClipWires(editor, shape.id).flatMap((id): Pass[] => {
    const points = getWirePoints(editor, id);
    const at = getWireClips(editor, id).findIndex((b) => b.toId === shape.id) + 1;
    return at && points[at + 1] ? [{ previous: points[at - 1], next: points[at + 1] }] : [];
  });
  return clipFlow(passes, shape.props.axis);
});

/** The same, as anchors: with the wire's own slot in each clip, and the way it's heading there. */
function getWireStops(editor: Editor, wireId: TLShapeId): Anchor[] {
  const points = getWirePoints(editor, wireId);
  return points.map((point, i) => {
    const clip = getWireClips(editor, wireId)[i - 1] && editor.getShape(getWireClips(editor, wireId)[i - 1].toId);
    if (!isClip(clip)) return { x: point.x, y: point.y, dx: 1, dy: 0 };
    const slots = getClipWires(editor, clip.id);
    // Wires leaving together head the same way, wherever each has come from.
    const route = getWireRoute(editor, wireId);
    const from = getRibbon(editor, wireId, i).map((id) => (id === wireId ? points[i - 1] : getWirePoints(editor, id)[getWireRoute(editor, id).indexOf(route[i]) - 1]));
    const previous = { x: from.reduce((s, p) => s + p.x, 0) / from.length, y: from.reduce((s, p) => s + p.y, 0) / from.length };
    return slotAnchor(point, clip.props.axis, slots.indexOf(wireId), slots.length, { previous, next: points[i + 1] }, clipFlows.get(editor, clip.id) ?? 1);
  });
}

/** What a wire joins, in order: its source port, the clips it runs through, its destination port. */
function getWireRoute(editor: Editor, wireId: TLShapeId): string[] {
  const { start, end } = getWireBindings(editor, wireId);
  // A loose end is shared with nothing.
  const port = (b: typeof start, terminal: string) => (b ? `${b.toId} ${b.props.portId}` : `${wireId} ${terminal}`);
  return [port(start, 'start'), ...getWireClips(editor, wireId).map((b) => b.toId), port(end, 'end')];
}

/**
 * The wires making the same leg of a route as this one (itself included), in
 * their clip's order: out of the same clip and on to the same port or clip, or
 * into the same clip from the same port.
 */
function getRibbon(editor: Editor, wireId: TLShapeId, leg: number): TLShapeId[] {
  const clips = getWireClips(editor, wireId);
  const pulled = pulledWire.get(editor)?.wireId;
  if (!clips.length || pulled === wireId) return [wireId];
  const [from, to] = getWireRoute(editor, wireId).slice(leg, leg + 2);
  return getClipWires(editor, clips[Math.max(0, leg - 1)].toId).filter((id) => {
    if (id === pulled) return false;
    const route = getWireRoute(editor, id);
    const at = route.indexOf(from);
    return at >= 0 && route[at + 1] === to;
  });
}

/** A wire's path on the page, one leg between each pair of stops. */
function getWireLegs(editor: Editor, wireId: TLShapeId): Segment[][] {
  const stops = getWireStops(editor, wireId);
  if (stops.length < 2) return [];
  const pull = pulledWire.get(editor);
  if (stops.length === 2 && pull?.wireId !== wireId) return [cableSegments(stops)];
  const at = pull?.wireId === wireId ? nearestOn(cableSegments(stops), pull.point).segment : -1;
  const last = stops.length - 2;
  return stops.slice(1).map((b, leg) => {
    const a = stops[leg];
    if (pull && leg === at) {
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return cableSegments([a, { ...pull.point, dx: (b.x - a.x) / length, dy: (b.y - a.y) / length }, b]);
    }
    const ribbon = leg === 0 || leg === last ? getRibbon(editor, wireId, leg) : [];
    if (ribbon.length > 1) {
      const index = ribbon.indexOf(wireId);
      return leg === 0 ? ribbonSegments(a, 'source', b, index, ribbon.length) : ribbonSegments(b, 'destination', a, index, ribbon.length);
    }
    return cableSegments([a, b]);
  });
}

/** A wire's whole path, on the page. */
export function getWireSegments(editor: Editor, wireId: TLShapeId): Segment[] {
  return getWireLegs(editor, wireId).flat();
}

/**
 * The casing a wire draws, on the page. Casings separate cables that cross, but
 * would cut cables running together into slivers as they close up. So where
 * wires form a ribbon, the one at the back draws the casing for them all.
 */
export function getWireCasing(editor: Editor, wireId: TLShapeId): string {
  const behind = (a: TLShapeId, b: TLShapeId) => {
    // Compared from the page down, as they may be in different groups. Cables are at the back of whatever they're in.
    const depths = (id: TLShapeId) => [...editor.getShapeAncestors(id), editor.getShape(id)!].map((s) => (s.type === 'wire' ? `0${s.index}` : `1${s.index}`)).join(' ');
    const [i, j] = [depths(a), depths(b)];
    return i < j || (i === j && a < b);
  };
  return getWireLegs(editor, wireId)
    .flatMap((own, leg) => {
      const ribbon = getRibbon(editor, wireId, leg);
      if (ribbon.length < 2) return [own];
      if (ribbon.some((id) => id !== wireId && behind(id, wireId))) return [];
      const to = getWireRoute(editor, wireId)[leg + 1];
      return ribbon.map((id) => getWireLegs(editor, id)[getWireRoute(editor, id).indexOf(to) - 1]);
    })
    .map(cablePath)
    .join(' ');
}

/** Whether a wire is picked out: selected itself, or held by a selected clip. */
export function isWireLit(editor: Editor, wireId: TLShapeId): boolean {
  const selected = editor.getSelectedShapeIds();
  return selected.includes(wireId) || getWireClips(editor, wireId).some((b) => selected.includes(b.toId));
}

/** The clip at a point, if any, with a little room for error. */
export function getClipAt(editor: Editor, point: Point): ClipShape | null {
  const shape = editor.getShapeAtPoint(point, { hitInside: true, margin: 8 / editor.getZoomLevel(), filter: isClip });
  return isClip(shape) ? shape : null;
}

/** Runs wires through a clip, joining each one's route where it already comes nearest. */
export function addToClip(editor: Editor, clipId: TLShapeId, wires: TLShapeId[]) {
  const clip = editor.getShape(clipId);
  if (!isClip(clip)) return;
  for (const wire of wires) {
    const route = getWireClips(editor, wire);
    if (route.some((b) => b.toId === clipId)) continue;
    const at = nearestOn(cableSegments(getWireStops(editor, wire)), clipPoint(editor, clipId)).segment;
    const before = route[at - 1]?.props.order ?? (route[at]?.props.order ?? 0) - 2;
    const after = route[at]?.props.order ?? before + 2;
    editor.createBinding({ type: 'clip', fromId: wire, toId: clipId, props: { order: (before + after) / 2 } });
  }
}

export function removeFromClips(editor: Editor, wires: TLShapeId[]) {
  editor.deleteBindings(wires.flatMap((wire) => getWireClips(editor, wire)));
}

/**
 * Clips wires together: at `point` if one of them passes near it, otherwise in
 * the middle of them. The clip faces the way they're heading there.
 */
export function clipWires(editor: Editor, wires: TLShapeId[], point?: Point): TLShapeId | null {
  if (!wires.length) return null;
  const paths = wires.map((id) => getWireSegments(editor, id));
  const near = 120 / editor.getZoomLevel();
  const pointed = point && paths.some((path) => nearestOn(path, point).distance < near);
  const mean = (points: Point[]) => ({ x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length });
  const middle = pointed ? point : mean(wires.flatMap((id) => { const e = getWireEnds(editor, id); return e ? [mean([e.source, e.destination])] : []; }));
  const spots = paths.map((path) => nearestOn(path, middle));
  const at = pointed ? middle : mean(spots.map((s) => s.point));
  const across = spots.reduce((s, n) => s + Math.abs(n.heading.x), 0);
  const up = spots.reduce((s, n) => s + Math.abs(n.heading.y), 0);
  return createClip(editor, wires, at, across >= up ? 'horizontal' : 'vertical');
}

export function createClip(editor: Editor, wires: TLShapeId[], at: Point, axis: ClipAxis): TLShapeId {
  const id = createShapeId();
  editor.run(() => {
    editor.createShape({ id, type: 'clip', parentId: editor.getCurrentPageId(), x: at.x, y: at.y, props: { axis, label: '' } });
    addToClip(editor, id, wires);
  });
  return id;
}

/**
 * Removes clips that no longer hold any wires, e.g. after deleting them or
 * copying a clip alone. Checked once the current action is over: creating or
 * pasting a clip makes the shape first and attaches its wires afterwards. No
 * undo mark is set, so it belongs to the same undo step.
 */
export function tidyClips(editor: Editor): () => void {
  let pending = new Set<TLShapeId>();
  const check = (id: TLShapeId) => {
    if (!pending.size) queueMicrotask(tidy);
    pending.add(id);
  };
  const tidy = () => {
    const empty = [...pending].filter((id) => editor.getShape(id) && !editor.getBindingsToShape(id, 'clip').length);
    pending = new Set();
    if (empty.length && !editor.isDisposed) editor.deleteShapes(empty);
  };
  const cleanups = [
    editor.sideEffects.registerAfterCreateHandler('shape', (shape) => {
      if (isClip(shape)) check(shape.id);
    }),
    editor.sideEffects.registerAfterDeleteHandler('binding', (binding) => {
      if (binding.type === 'clip') check(binding.toId);
    }),
  ];
  return () => cleanups.forEach((c) => c());
}
