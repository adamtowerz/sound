/**
 * Audio focus: one module that's always the one heard, whatever is selected.
 * It's a way of listening, not part of the patch, so it isn't saved or undone.
 */
import { atom, react, type Editor, type TLShape, type TLShapeId } from 'tldraw';
import { insideId } from '../audio/compile';
import { isMacro } from './macros';
import type { ModuleShape } from './ModuleShapeUtil';

/** The engine's id for the focused module (which may be inside a macro), if there is one. */
export const audioFocus = atom<string | null>('audio focus', null);

/** Whether the focused module is somewhere inside this macro. */
export const holdsAudioFocus = (nodeId: string) => !!audioFocus.get()?.startsWith(insideId(nodeId, ''));

/** Whether there's a module with this engine id, looking inside macros. */
export function hasNode(find: (id: string) => TLShape | undefined, nodeId: string): boolean {
  const [id, ...inside] = nodeId.split('/');
  const shape = find(id);
  if (shape?.type !== 'module') return false;
  if (!inside.length) return true;
  if (!isMacro(shape as ModuleShape)) return false;
  const { shapes } = (shape as ModuleShape).props.macro!;
  return hasNode((childId) => shapes.find((s) => s.id === childId), inside.join('/'));
}

/** Ends the focus when its module is deleted. `editor` is the document's own canvas. */
export function dropLostFocus(editor: Editor): () => void {
  return react('drop lost audio focus', () => {
    const id = audioFocus.get();
    if (id && !hasNode((shapeId) => editor.getShape(shapeId as TLShapeId), id)) audioFocus.set(null);
  });
}

/** Moves the camera to the focused module, or to the macro on this canvas that it's in. */
export function centerOnFocus(editor: Editor) {
  const id = audioFocus.get()?.split('/')[0] as TLShapeId | undefined;
  const bounds = id && editor.getShapePageBounds(id);
  if (bounds) editor.centerOnPoint(bounds.center, { animation: { duration: 250 } });
}
