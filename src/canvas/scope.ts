/**
 * Which canvas is which. The document's own canvas and any macros open on top
 * of it each have an editor; the engine knows modules inside a macro by ids
 * that start with the macro's own.
 */
import { atom, type Editor, type TLShapeId } from 'tldraw';

const prefixes = new WeakMap<Editor, string>();

export function setScope(editor: Editor, prefix: string) {
  prefixes.set(editor, prefix);
}

/** What the engine calls a shape on this canvas. */
export const nodeIdOf = (editor: Editor, shape: TLShapeId): string => (prefixes.get(editor) ?? '') + shape;

/** The canvases on screen, the one in use last. */
export const canvases = atom<readonly Editor[]>('canvases', []);
