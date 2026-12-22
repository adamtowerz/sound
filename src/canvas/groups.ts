/**
 * Groups are tldraw's own: modules that are selected and moved as one. They're
 * for arranging the canvas only, and the audio engine never sees them.
 */
import type { Editor, TLShape, TLShapeId } from 'tldraw';
import { getNextWireIndex } from './keepWiresAtBottom';
import type { ModuleShape } from './ModuleShapeUtil';
import { getWireBindings } from './WireBindingUtil';

/** What a new group would hold. Cables aren't chosen: they go where their modules go. */
const groupable = (editor: Editor): TLShape[] => editor.getSelectedShapes().filter((s) => s.type === 'module' || s.type === 'group');
export const canGroup = (editor: Editor): boolean => groupable(editor).length > 1;
export const canUngroup = (editor: Editor): boolean => editor.getSelectedShapes().some((s) => s.type === 'group');

export function groupSelection(editor: Editor) {
  if (!canGroup(editor)) return;
  editor.markHistoryStoppingPoint('group');
  editor.groupShapes(groupable(editor));
}

/** The selected modules, counting those in selected groups. */
export function selectedModules(editor: Editor): ModuleShape[] {
  const ids = editor.getShapeAndDescendantIds(editor.getSelectedShapeIds());
  return [...ids].map((id) => editor.getShape(id)).filter((s): s is ModuleShape => s?.type === 'module');
}

/** Modules have one size and stay upright, so a group of them does too. tldraw doesn't allow replacing its group shape, only adjusting it. */
export function keepGroupsUpright(editor: Editor) {
  const util = editor.getShapeUtil('group');
  util.canResize = () => false;
  util.hideResizeHandles = () => true;
  util.hideRotateHandle = () => true;
}

/** The modules a cable joins, or null while it has a loose end. */
function joined(editor: Editor, wire: TLShapeId): TLShape[] | null {
  const { start, end } = getWireBindings(editor, wire);
  const from = start && editor.getShape(start.toId);
  const to = end && editor.getShape(end.toId);
  return from && to ? [from, to] : null;
}

/**
 * Puts each cable in the innermost group holding both its modules, and each
 * clip in the innermost one holding everything its cables join. So a group
 * takes the cables inside it along when it's moved, copied or deleted, and
 * cables that leave it stay on the canvas.
 */
export function settleCables(editor: Editor) {
  const page = editor.getCurrentPageId();
  const home = (modules: TLShape[]) => editor.findCommonAncestor(modules) ?? page;
  for (const shape of editor.getCurrentPageShapes()) {
    if (shape.type === 'wire') {
      const modules = joined(editor, shape.id);
      const parent = modules && home(modules);
      if (parent && parent !== shape.parentId) editor.reparentShapes([shape.id], parent, getNextWireIndex(editor, parent));
    } else if (shape.type === 'clip') {
      const modules = editor.getBindingsToShape(shape.id, 'clip').map((b) => joined(editor, b.fromId));
      if (!modules.length || modules.includes(null)) continue;
      const parent = home(modules.flatMap((m) => m ?? []));
      if (parent !== shape.parentId) editor.reparentShapes([shape.id], parent);
    }
  }
}

/** Settles cables after anything that could change where they belong, as part of the same undo step. */
export function keepCablesSettled(editor: Editor): () => void {
  let stale = false;
  const mark = () => void (stale = true);
  const cleanups = [
    editor.sideEffects.registerAfterChangeHandler('shape', (prev, next) => {
      if (prev.parentId !== next.parentId) mark();
    }),
    editor.sideEffects.registerAfterCreateHandler('binding', mark),
    editor.sideEffects.registerAfterChangeHandler('binding', mark),
    editor.sideEffects.registerAfterDeleteHandler('binding', mark),
    editor.sideEffects.registerOperationCompleteHandler(() => {
      // A cable whose end is being dragged is settled when it's let go.
      if (!stale || editor.isIn('select.dragging_handle')) return;
      stale = false;
      settleCables(editor);
    }),
  ];
  return () => cleanups.forEach((c) => c());
}
