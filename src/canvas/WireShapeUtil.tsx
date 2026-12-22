// Adapted from tldraw's workflow starter kit (MIT): https://github.com/tldraw/tldraw/tree/main/templates/workflow
import {
  CubicBezier2d,
  Mat,
  Polyline2d,
  SVGContainer,
  ShapeUtil,
  Vec,
  useEditor,
  useValue,
  vecModelValidator,
  type Editor,
  type IndexKey,
  type RecordProps,
  type TLHandle,
  type TLHandleDragInfo,
  type TLShape,
  type TLShapeId,
  type VecModel,
} from 'tldraw';
import { useLayoutEffect, useRef } from 'react';
import { engine } from '../audio/engine';
import { useFrame } from '../ui/frames';
import { activityColor, COLORS, latest, levels, meterUnit } from '../ui/signal';
import { cablePath, pointOn, type Segment } from './cable';
import { addToClip, getClipAt, getWireCasing, getWireSegments, isWireLit, pulledWire } from './clips';
import { settleCables } from './groups';
import type { Terminal } from './layout';
import { describeModule } from './macros';
import { plugType } from './Port';
import { getPortAtPoint, getWireKind, updatePortState } from './ports';
import { nodeIdOf } from './scope';
import { bindWire, getWireBindings, unbindWire } from './WireBindingUtil';

declare module 'tldraw' {
  export interface TLGlobalShapePropsMap {
    wire: { start: VecModel; end: VecModel };
  }
}

/**
 * A wire from an output port (its `start`) to an input port (its `end`). Each
 * end is attached with a WireBinding; `start`/`end` props are only used for an
 * end that's unattached, i.e. while it's being dragged.
 */
export type WireShape = TLShape<'wire'>;

export class WireShapeUtil extends ShapeUtil<WireShape> {
  static override type = 'wire' as const;
  static override props: RecordProps<WireShape> = {
    start: vecModelValidator,
    end: vecModelValidator,
  };

  getDefaultProps(): WireShape['props'] {
    return { start: { x: 0, y: 0 }, end: { x: 100, y: 100 } };
  }

  override canEdit() {
    return false;
  }
  override canResize() {
    return false;
  }
  override canSnap() {
    return false;
  }
  override hideResizeHandles() {
    return true;
  }
  override hideRotateHandle() {
    return true;
  }
  override hideSelectionBoundsBg() {
    return true;
  }
  override hideSelectionBoundsFg() {
    return true;
  }
  override getBoundsSnapGeometry() {
    return { points: [] };
  }

  getGeometry(wire: WireShape) {
    const segments = getLocalSegments(this.editor, wire);
    if (segments.length === 1) {
      const [start, cp1, cp2, end] = segments[0].map(Vec.From);
      return new CubicBezier2d({ start, cp1, cp2, end });
    }
    const points = segments.flatMap((s, i) => Array.from({ length: i ? 12 : 13 }, (_, k) => Vec.From(pointOn(s, (i ? k + 1 : k) / 12))));
    return new Polyline2d({ points });
  }

  override getHandles(wire: WireShape): TLHandle[] {
    const segments = getLocalSegments(this.editor, wire);
    const start = segments[0][0];
    const end = segments[segments.length - 1][3];
    return [
      { id: 'start', type: 'vertex', index: 'a0' as IndexKey, x: start.x, y: start.y },
      { id: 'end', type: 'vertex', index: 'a1' as IndexKey, x: end.x, y: end.y },
    ];
  }

  /** Dragging an end attaches it to a compatible port under the pointer, or leaves it loose. */
  override onHandleDrag(wire: WireShape, { handle }: TLHandleDragInfo<WireShape>) {
    const terminal = handle.id as Terminal;
    const other = getWireBindings(this.editor, wire.id)[terminal === 'start' ? 'end' : 'start'];
    const kind = getWireKind(this.editor, wire.id);
    updatePortState(this.editor, { eligible: { terminal, kind } });

    const pagePoint = this.editor.getShapePageTransform(wire).applyToPoint(handle);
    const target = getPortAtPoint(this.editor, pagePoint, { terminal, kind, margin: 8 });

    if (!target || target.shape.id === other?.toId) {
      updatePortState(this.editor, { hinting: null });
      unbindWire(this.editor, wire.id, terminal);
      return { ...wire, props: { ...wire.props, [terminal]: { x: handle.x, y: handle.y } } };
    }

    updatePortState(this.editor, { hinting: { shapeId: target.shape.id, portId: target.port.id } });
    bindWire(this.editor, wire.id, target.shape.id, { portId: target.port.id, terminal });
    return wire;
  }

  /** A wire that isn't attached at both ends when let go is removed. */
  override onHandleDragEnd(wire: WireShape) {
    updatePortState(this.editor, { hinting: null, eligible: null });
    const { start, end } = getWireBindings(this.editor, wire.id);
    if (!start || !end) this.editor.deleteShapes([wire.id]);
    else settleCables(this.editor);
  }

  override onHandleDragCancel() {
    updatePortState(this.editor, { hinting: null, eligible: null });
  }

  // Dragging a cable by its middle pulls it towards the pointer, to drop it on
  // a clip. The shape itself stays where it is: its ends are held by its ports.
  override onTranslate(initial: WireShape) {
    if (this.editor.getOnlySelectedShapeId() !== initial.id) return;
    const { x, y } = this.editor.inputs.getCurrentPagePoint();
    const clip = getClipAt(this.editor, { x, y });
    pulledWire.set(this.editor, { wireId: initial.id, point: { x, y }, clipId: clip?.id ?? null });
    return { id: initial.id, type: 'wire' as const, x: initial.x, y: initial.y };
  }

  override onTranslateEnd(initial: WireShape) {
    const pull = pulledWire.get(this.editor);
    pulledWire.set(this.editor, null);
    if (pull?.wireId === initial.id && pull.clipId) addToClip(this.editor, pull.clipId, [initial.id]);
  }

  override onTranslateCancel() {
    pulledWire.set(this.editor, null);
  }

  component(wire: WireShape) {
    return <Wire wire={wire} />;
  }

  getIndicatorPath(wire: WireShape) {
    return new Path2D(cablePath(getLocalSegments(this.editor, wire)));
  }
}

/**
 * A cable: a casing in the canvas colour (so crossings read as over/under)
 * under a grey core. Width and dash give the signal type, brightness follows
 * the level it carries, and the one accent colour marks selection.
 */
function Wire({ wire }: { wire: WireShape }) {
  const editor = useEditor();
  const d = useValue('wire path', () => cablePath(getLocalSegments(editor, wire)), [editor, wire]);
  const casing = useValue('wire casing', () => getWireCasing(editor, wire.id), [editor, wire.id]);
  // The casing is drawn on the page, and the cable may be in a group.
  const toShape = useValue('wire transform', () => Mat.toCssString(Mat.Inverse(editor.getShapePageTransform(wire.id))), [editor, wire.id]);
  const style = useValue('wire style', () => getWireStyle(editor, wire.id), [editor, wire.id]);
  const selected = useValue('wire selected', () => isWireLit(editor, wire.id), [editor, wire.id]);
  const core = useRef<SVGPathElement>(null);

  const shown = useRef('');
  // While selected, the stylesheet's colour applies rather than the level's.
  useLayoutEffect(() => {
    if (!selected) return;
    core.current?.style.removeProperty('stroke');
    shown.current = '';
  }, [selected]);

  useFrame(nodeIdOf(editor, wire.id), (_, settle) => {
    if (!settle || !core.current) return;
    const analyser = style.source ? engine.getAnalyser(style.source, style.port) : null;
    const level = !analyser ? 0 : style.type === 'audio' ? meterUnit(levels(analyser).rms) : Math.min(1, Math.abs(latest(analyser)));
    const color = activityColor(COLORS.cable, COLORS.cableHot, 0.15 + level * 0.85);
    // Repainting a cable repaints everything within its reach, so only when it's changed.
    if (color !== shown.current) core.current.style.stroke = shown.current = color;
  }, { active: style.type !== 'gate' && !selected });

  return (
    <SVGContainer className={`wire plug-${style.type} ${selected ? 'selected' : ''}`}>
      <path className="wire-casing" d={casing} transform={toShape} />
      <path className="wire-core" d={d} ref={core} />
    </SVGContainer>
  );
}

/** Signal type (as drawn), and the module and port feeding the wire. */
function getWireStyle(editor: Editor, wire: TLShapeId): { type: 'audio' | 'cv' | 'gate'; source?: string; port?: string } {
  const { start, end } = getWireBindings(editor, wire);
  const kind = getWireKind(editor, wire);
  let type: 'audio' | 'cv' | 'gate' = kind === 'audio' ? 'audio' : 'gate';
  const target = end && editor.getShape(end.toId);
  if (type === 'audio' && target && editor.isShapeOfType(target, 'module')) {
    const port = describeModule(target).def?.inputs.find((p) => p.id === end.props.portId);
    if (port) type = plugType(port);
  }
  return { type, source: start && nodeIdOf(editor, start.toId), port: start?.props.portId };
}

/** The wire's path in its own space. */
function getLocalSegments(editor: Editor, wire: WireShape): Segment[] {
  const toShape = Mat.Inverse(editor.getShapePageTransform(wire));
  return getWireSegments(editor, wire.id).map((s) => s.map((p) => Mat.applyToPoint(toShape, p).toJson()) as Segment);
}
