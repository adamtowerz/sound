/**
 * Clips hold cables together so a run of them can be routed as one. A cable is
 * bound to each clip it runs through; the audio engine never sees them.
 */
import { BindingUtil, createComputedCache, createShapeId, EditorAtom, T, type Editor, type TLBinding, type TLShape, type TLShapeId, type VecLike } from 'tldraw';
import { cableSegments, nearestOn, slotAnchor, slotOrder, type Anchor, type ClipAxis, type Point } from './cable';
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
    return slotOrder(members, shape, shape.props.axis) as TLShapeId[];
  },
  { areResultsEqual: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]) },
);

/** The wires in a clip, in the order they sit in it. */
export function getClipWires(editor: Editor, clip: TLShapeId): TLShapeId[] {
  return clipSlots.get(editor, clip) ?? [];
}

/** Everything a wire passes through, on the page. */
export function getWireAnchors(editor: Editor, wireId: TLShapeId): Anchor[] {
  const ends = getWireEnds(editor, wireId);
  if (!ends) return [];
  const clips = getWireClips(editor, wireId).flatMap((b) => {
    const clip = editor.getShape(b.toId);
    return isClip(clip) ? [clip] : [];
  });
  const stops: Point[] = [ends.source, ...clips, ends.destination];
  const anchors: Anchor[] = [
    { ...ends.source, dx: 1, dy: 0 },
    ...clips.map((clip, i) => {
      const slots = getClipWires(editor, clip.id);
      return slotAnchor(clip, clip.props.axis, slots.indexOf(wireId), slots.length, stops[i], stops[i + 2]);
    }),
    { ...ends.destination, dx: 1, dy: 0 },
  ];

  const pull = pulledWire.get(editor);
  if (pull?.wireId === wireId) {
    const at = nearestOn(cableSegments(anchors), pull.point).segment;
    const [a, b] = [anchors[at], anchors[at + 1]];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    anchors.splice(at + 1, 0, { ...pull.point, dx: (b.x - a.x) / length, dy: (b.y - a.y) / length });
  }
  return anchors;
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
    const at = nearestOn(cableSegments(getWireAnchors(editor, wire)), clip).segment;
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
  const paths = wires.map((id) => cableSegments(getWireAnchors(editor, id)));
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
    editor.createShape({ id, type: 'clip', x: at.x, y: at.y, props: { axis, label: '' } });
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
