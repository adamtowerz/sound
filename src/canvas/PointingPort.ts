// Adapted from tldraw's workflow starter kit (MIT): https://github.com/tldraw/tldraw/tree/main/templates/workflow
import { StateNode, createShapeId, type TLPointerEventInfo, type TLShapeId } from 'tldraw';
import type { Terminal } from './layout';
import { getNextWireIndex } from './keepWiresAtBottom';
import { bindWire } from './WireBindingUtil';

interface PointingPortInfo {
  shapeId: TLShapeId;
  portId: string;
  terminal: Terminal;
}

/**
 * A child state of the select tool, entered on pointer-down on a port. Once
 * the pointer moves far enough it creates a wire attached to that port and
 * hands over to tldraw's handle dragging for the wire's loose end.
 */
export class PointingPort extends StateNode {
  static override id = 'pointing_port';

  private info?: PointingPortInfo;

  override onEnter(info: PointingPortInfo) {
    this.info = info;
  }

  override onPointerMove(info: TLPointerEventInfo) {
    if (!this.info || !this.editor.inputs.getIsDragging()) return;
    const { shapeId, portId, terminal } = this.info;

    const markId = this.editor.markHistoryStoppingPoint('create wire');
    const wireId = createShapeId();
    // Anchor at the press point: tldraw moves the dragged handle by the
    // pointer's offset from there, so the loose end tracks the cursor exactly.
    const point = this.editor.inputs.getOriginPagePoint();
    this.editor.createShape({
      type: 'wire',
      id: wireId,
      parentId: this.editor.getCurrentPageId(),
      x: point.x,
      y: point.y,
      index: getNextWireIndex(this.editor),
      props: { start: { x: 0, y: 0 }, end: { x: 0, y: 0 } },
    });
    bindWire(this.editor, wireId, shapeId, { portId, terminal });

    const loose = terminal === 'start' ? 'end' : 'start';
    this.parent.transition('dragging_handle', {
      ...info,
      target: 'handle',
      shape: this.editor.getShape(wireId)!,
      handle: this.editor.getShapeHandles(wireId)!.find((h) => h.id === loose)!,
      creatingMarkId: markId,
      isCreating: true,
    });
  }

  override onPointerUp(info: TLPointerEventInfo) {
    this.parent.transition('idle', info);
  }

  override onCancel() {
    this.parent.transition('idle');
  }
}
