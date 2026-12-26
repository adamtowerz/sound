/** Which macros are open, and moving what's edited in them back to the canvas they're on. */
import { atom, type Editor, type TLShapeId } from 'tldraw';
import { describeModule, isMacro, PAGE, type MacroContent } from './macros';
import type { ModuleShape } from './ModuleShapeUtil';
import { nodeIdOf } from './scope';
import { insideId } from '../audio/compile';

export interface OpenMacro {
  /** The canvas the macro is on. */
  parent: Editor;
  shapeId: TLShapeId;
  /** What the engine's ids for the modules inside start with. */
  prefix: string;
  /** Writes any edits not yet passed on. Set while its canvas is up. */
  save?: () => void;
}

/** From the outermost in: a macro inside a macro opens on top of it. */
export const openMacros = atom<readonly OpenMacro[]>('open macros', []);

export function getMacro(parent: Editor, id: TLShapeId): (ModuleShape & { props: { macro: MacroContent } }) | null {
  const shape = parent.getShape(id);
  return shape && parent.isShapeOfType(shape, 'module') && isMacro(shape) ? shape : null;
}

export function openMacro(parent: Editor, shapeId: TLShapeId) {
  if (!getMacro(parent, shapeId) || openMacros.get().some((m) => m.parent === parent)) return;
  // Everything done while it's open is one step to undo on this canvas; inside, each edit is its own.
  parent.markHistoryStoppingPoint('edit macro');
  parent.selectNone();
  parent.blur();
  openMacros.update((open) => [...open, { parent, shapeId, prefix: insideId(nodeIdOf(parent, shapeId), '') }]);
}

/** Closes the innermost macros until `depth` are left open. */
export function closeMacros(depth: number) {
  while (openMacros.get().length > depth) {
    const macro = openMacros.get().at(-1)!;
    macro.save?.();
    dropLostCables(macro);
    openMacros.update((open) => open.slice(0, -1));
    macro.parent.focus();
  }
}

/** Cables on the canvas outside can't stay plugged into sockets that were removed inside. */
function dropLostCables({ parent, shapeId }: OpenMacro) {
  const shape = getMacro(parent, shapeId);
  if (!shape) return;
  const { ports } = describeModule(shape).layout;
  const lost = parent.getBindingsToShape(shapeId, 'wire').filter((b) => !ports[b.props.portId]);
  if (lost.length) parent.deleteShapes(lost.map((b) => b.fromId));
}

export function renameMacro({ parent, shapeId }: OpenMacro, name: string) {
  const shape = getMacro(parent, shapeId);
  if (shape) parent.updateShape({ id: shapeId, type: 'module', props: { macro: { ...shape.props.macro, name } } });
}

/** Fills a macro's canvas from the shape it's stored in, and from then on stores what's done there. */
export function linkMacro(editor: Editor, open: OpenMacro): () => void {
  const { parent, shapeId } = open;
  const { store } = editor;
  const records = () => {
    const all = store.allRecords();
    return {
      shapes: all.filter((r) => r.typeName === 'shape'),
      bindings: all.filter((r) => r.typeName === 'binding'),
    };
  };
  const content = getMacro(parent, shapeId)?.props.macro;
  if (content && !editor.getCurrentPageShapes().length) {
    const page = editor.getCurrentPageId();
    editor.run(() => store.put([...content.shapes.map((s) => (s.parentId === PAGE ? { ...s, parentId: page } : s)), ...content.bindings]), { history: 'ignore' });
    editor.clearHistory();
  }

  let saved = records();
  const same = <T,>(a: T[], b: T[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const save = () => {
    const now = records();
    if (same(now.shapes, saved.shapes) && same(now.bindings, saved.bindings)) return;
    saved = now;
    const shape = getMacro(parent, shapeId);
    if (shape) parent.updateShape({ id: shapeId, type: 'module', props: { macro: { name: shape.props.macro.name, ...now } } });
  };
  open.save = save;
  // Told once a frame at most, so a knob being turned isn't stored more often than that.
  const stop = store.listen(save, { scope: 'document' });
  return () => {
    stop();
    if (open.save === save) open.save = undefined;
  };
}
