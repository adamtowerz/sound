// Adapted from tldraw's workflow starter kit (MIT): https://github.com/tldraw/tldraw/tree/main/templates/workflow
import { getIndexBetween, getIndicesBetween, type Editor, type IndexKey, type TLParentId, type TLShapePartial } from 'tldraw';

/** Keeps wires below every other shape on their parent, so they never cover modules. */
export function keepWiresAtBottom(editor: Editor): () => void {
  let pending = new Set<TLParentId>();

  const cleanups = [
    editor.sideEffects.registerAfterCreateHandler('shape', (shape, source) => {
      if (source !== 'remote') pending.add(shape.parentId);
    }),
    editor.sideEffects.registerAfterChangeHandler('shape', (prev, next, source) => {
      if (source === 'remote') return;
      if (prev.parentId === next.parentId && prev.index === next.index) return;
      pending.add(next.parentId);
    }),
    editor.sideEffects.registerOperationCompleteHandler(() => {
      if (pending.size === 0) return;
      const parents = pending;
      pending = new Set();
      const updates: TLShapePartial[] = [];

      for (const parentId of parents) {
        const children = editor.getSortedChildIdsForParent(parentId).map((id) => editor.getShape(id)!);
        // Find the top-most wire; any non-wire below it moves up above it.
        let i = children.length - 1;
        let topWire: IndexKey | null = null;
        let aboveTopWire: IndexKey | null = null;
        for (; i >= 0; i--) {
          if (children[i].type === 'wire') {
            topWire = children[i].index;
            break;
          }
          aboveTopWire = children[i].index;
        }
        const toMove = children.slice(0, Math.max(i, 0)).filter((s) => s.type !== 'wire');
        const indices = getIndicesBetween(topWire, aboveTopWire, toMove.length);
        toMove.forEach((s, j) => updates.push({ id: s.id, type: s.type, index: indices[j] }));
      }
      if (updates.length) editor.updateShapes(updates);
    }),
  ];
  return () => cleanups.forEach((c) => c());
}

/** An index for a new wire: above existing wires but below everything else. */
export function getNextWireIndex(editor: Editor, parentId: TLParentId = editor.getCurrentPageId()) {
  const children = editor.getSortedChildIdsForParent(parentId);
  let above: IndexKey | null = null;
  for (let i = children.length - 1; i >= 0; i--) {
    const child = editor.getShape(children[i])!;
    if (child.type === 'wire') return getIndexBetween(child.index, above);
    above = child.index;
  }
  return getIndexBetween(null, above);
}
