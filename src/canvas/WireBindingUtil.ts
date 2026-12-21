// Adapted from tldraw's workflow starter kit (MIT): https://github.com/tldraw/tldraw/tree/main/templates/workflow
import {
  BindingUtil,
  createComputedCache,
  T,
  type BindingOnShapeDeleteOptions,
  type BindingOnShapeIsolateOptions,
  type Editor,
  type TLBinding,
  type TLShape,
  type TLShapeId,
} from 'tldraw';
import type { Terminal } from './layout';
import { getModulePorts } from './ports';

declare module 'tldraw' {
  export interface TLGlobalBindingPropsMap {
    wire: { portId: string; terminal: Terminal };
  }
}

/** Binds one end of a wire shape (`fromId`) to a port on a module shape (`toId`). */
export type WireBinding = TLBinding<'wire'>;

export class WireBindingUtil extends BindingUtil<WireBinding> {
  static override type = 'wire' as const;
  static override props = {
    portId: T.string,
    terminal: T.literalEnum('start', 'end'),
  };

  override getDefaultProps() {
    return {};
  }

  // A wire can't outlive either module it joins, e.g. when duplicating one
  // module without the other, or deleting a module.
  override onBeforeIsolateToShape({ binding }: BindingOnShapeIsolateOptions<WireBinding>) {
    this.editor.deleteShapes([binding.fromId]);
  }

  override onBeforeDeleteToShape({ binding }: BindingOnShapeDeleteOptions<WireBinding>) {
    this.editor.deleteShapes([binding.fromId]);
  }
}

export interface WireBindings {
  start?: WireBinding;
  end?: WireBinding;
}

const wireBindingsCache = createComputedCache(
  'wire bindings',
  (editor: Editor, wire: TLShape) => {
    const result: WireBindings = {};
    for (const b of editor.getBindingsFromShape(wire.id, 'wire')) result[b.props.terminal] = b;
    return result;
  },
  {
    areRecordsEqual: (a, b) => a.id === b.id,
    areResultsEqual: (a, b) => a.start === b.start && a.end === b.end,
  },
);

export function getWireBindings(editor: Editor, wire: TLShapeId): WireBindings {
  return wireBindingsCache.get(editor, wire) ?? {};
}

/** Page-space position of the port a binding points at. */
export function getBindingPagePoint(editor: Editor, binding: WireBinding) {
  const module = editor.getShape(binding.toId);
  if (!module || !editor.isShapeOfType(module, 'module')) return null;
  const port = getModulePorts(module)[binding.props.portId];
  if (!port) return null;
  return editor.getShapePageTransform(module).applyToPoint(port);
}

/** Points one end of a wire at a port, keeping at most one binding per end. */
export function bindWire(editor: Editor, wire: TLShapeId, module: TLShapeId, props: WireBinding['props']) {
  const existing = editor.getBindingsFromShape(wire, 'wire').filter((b) => b.props.terminal === props.terminal);
  if (existing.length > 1) editor.deleteBindings(existing.slice(1));
  if (existing[0]) {
    editor.updateBinding({ ...existing[0], toId: module, props });
  } else {
    editor.createBinding({ type: 'wire', fromId: wire, toId: module, props });
  }
}

export function unbindWire(editor: Editor, wire: TLShapeId, terminal: Terminal) {
  editor.deleteBindings(editor.getBindingsFromShape(wire, 'wire').filter((b) => b.props.terminal === terminal));
}
