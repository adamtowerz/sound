// Adapted from tldraw's workflow starter kit (MIT): https://github.com/tldraw/tldraw/tree/main/templates/workflow
import {
  CubicBezier2d,
  Mat,
  SVGContainer,
  ShapeUtil,
  Vec,
  clamp,
  useEditor,
  useValue,
  vecModelValidator,
  type Editor,
  type IndexKey,
  type RecordProps,
  type TLHandle,
  type TLHandleDragInfo,
  type TLShape,
  type VecLike,
  type VecModel,
} from 'tldraw';
import type { Terminal } from './layout';
import { getPortAtPoint, getWireKind, updatePortState } from './ports';
import { bindWire, getBindingPagePoint, getWireBindings, unbindWire } from './WireBindingUtil';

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
    const { start, end } = getWireTerminals(this.editor, wire);
    const [cp1, cp2] = getControlPoints(start, end);
    return new CubicBezier2d({ start: Vec.From(start), cp1, cp2, end: Vec.From(end) });
  }

  override getHandles(wire: WireShape): TLHandle[] {
    const { start, end } = getWireTerminals(this.editor, wire);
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
  }

  override onHandleDragCancel() {
    updatePortState(this.editor, { hinting: null, eligible: null });
  }

  component(wire: WireShape) {
    return <Wire wire={wire} />;
  }

  getIndicatorPath(wire: WireShape) {
    const { start, end } = getWireTerminals(this.editor, wire);
    return new Path2D(getWirePath(start, end));
  }
}

function Wire({ wire }: { wire: WireShape }) {
  const editor = useEditor();
  const { start, end } = useValue('wire terminals', () => getWireTerminals(editor, wire), [editor, wire]);
  const kind = useValue('wire kind', () => getWireKind(editor, wire.id), [editor, wire.id]);
  return (
    <SVGContainer className={`wire kind-${kind}`}>
      <path d={getWirePath(start, end)} />
    </SVGContainer>
  );
}

/** Horizontal-tangent bezier, so wires leave outputs rightwards and enter inputs from the left. */
function getControlPoints(start: VecLike, end: VecLike): [Vec, Vec] {
  const dx = end.x - start.x;
  const reach = Math.max(30, dx > 0 ? dx / 3 : clamp(Math.abs(dx) + 30, 0, 120));
  return [new Vec(start.x + reach, start.y), new Vec(end.x - reach, end.y)];
}

function getWirePath(start: VecLike, end: VecLike) {
  const [cp1, cp2] = getControlPoints(start, end);
  return `M ${start.x} ${start.y} C ${cp1.x} ${cp1.y} ${cp2.x} ${cp2.y} ${end.x} ${end.y}`;
}

/** The wire's ends in its own space: from bindings when attached, else from props. */
function getWireTerminals(editor: Editor, wire: WireShape) {
  const bindings = getWireBindings(editor, wire.id);
  const toShape = Mat.Inverse(editor.getShapePageTransform(wire));
  const resolve = (terminal: Terminal) => {
    const b = bindings[terminal];
    const page = b && getBindingPagePoint(editor, b);
    return page ? Mat.applyToPoint(toShape, page) : wire.props[terminal];
  };
  return { start: resolve('start'), end: resolve('end') };
}
