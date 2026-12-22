// Adapted from tldraw's workflow starter kit (MIT): https://github.com/tldraw/tldraw/tree/main/templates/workflow
import { EditorAtom, Vec, type Editor, type TLShapeId, type VecLike } from 'tldraw';
import type { PortKind } from '../audio/types';
import type { PortLayout, Terminal } from './layout';
import { describeModule } from './macros';
import type { ModuleShape } from './ModuleShapeUtil';
import { getWireBindings } from './WireBindingUtil';

export function getModulePorts(module: ModuleShape): Record<string, PortLayout> {
  return describeModule(module).layout.ports;
}

export interface PortRef {
  shapeId: TLShapeId;
  portId: string;
}

/** UI state for highlighting ports while a wire is being dragged. */
export interface PortState {
  /** The port the dragged wire end would attach to. */
  hinting: PortRef | null;
  /** Which ports the dragged wire end may attach to. */
  eligible: { terminal: Terminal; kind: PortKind } | null;
}

export const portState = new EditorAtom<PortState>('port state', () => ({ hinting: null, eligible: null }));

export function updatePortState(editor: Editor, update: Partial<PortState>) {
  portState.update(editor, (s) => ({ ...s, ...update }));
}

/** The nearest port of the given terminal and kind on the module under `point`. */
export function getPortAtPoint(editor: Editor, point: VecLike, opts: { terminal: Terminal; kind: PortKind; margin?: number }) {
  const shape = editor.getShapeAtPoint(point, {
    hitInside: true,
    margin: opts.margin,
    filter: (s) => editor.isShapeOfType(s, 'module'),
  });
  if (!shape || !editor.isShapeOfType(shape, 'module')) return null;

  const transform = editor.getShapePageTransform(shape);
  let best: PortLayout | null = null;
  let bestDistance = Infinity;
  for (const port of Object.values(getModulePorts(shape))) {
    if (port.terminal !== opts.terminal || port.kind !== opts.kind) continue;
    const d = Vec.Dist(point, transform.applyToPoint(port));
    if (d < bestDistance) {
      best = port;
      bestDistance = d;
    }
  }
  return best ? { shape, port: best } : null;
}

/** The kind of signal a wire carries, from whichever end is attached. */
export function getWireKind(editor: Editor, wire: TLShapeId): PortKind {
  const bindings = getWireBindings(editor, wire);
  for (const b of [bindings.start, bindings.end]) {
    if (!b) continue;
    const module = editor.getShape(b.toId);
    if (module && editor.isShapeOfType(module, 'module')) {
      const port = getModulePorts(module)[b.props.portId];
      if (port) return port.kind;
    }
  }
  return 'audio';
}
