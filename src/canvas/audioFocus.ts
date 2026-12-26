/**
 * Audio focus: one module or group that's always the one heard, whatever is selected.
 * It's a way of listening, not part of the patch, so it isn't saved or undone.
 */
import { atom, react, type Editor, type TLShape, type TLShapeId } from 'tldraw';
import { insideId } from '../audio/compile';
import { isMacro } from './macros';
import type { ModuleShape } from './ModuleShapeUtil';

/** What can be soloed or focused: anything with a sound of its own. */
export const canBeHeard = (shape: TLShape) => shape.type === 'module' || shape.type === 'group';

/** The engine's id for what's focused (which may be inside a macro), if there is one. */
export const audioFocus = atom<string | null>('audio focus', null);

/** Whether what's focused is somewhere inside this macro. */
export const holdsAudioFocus = (nodeId: string) => !!audioFocus.get()?.startsWith(insideId(nodeId, ''));

/** Whether there's a module or group with this engine id, looking inside macros. */
export function hasNode(find: (id: string) => TLShape | undefined, nodeId: string): boolean {
  const [id, ...inside] = nodeId.split('/');
  const shape = find(id);
  if (!shape || !canBeHeard(shape)) return false;
  if (!inside.length) return true;
  if (shape.type !== 'module' || !isMacro(shape as ModuleShape)) return false;
  const { shapes } = (shape as ModuleShape).props.macro!;
  return hasNode((childId) => shapes.find((s) => s.id === childId), inside.join('/'));
}

/** Ends the focus when its module is deleted, or its group is or is taken apart. `editor` is the document's own canvas. */
export function dropLostFocus(editor: Editor): () => void {
  return react('drop lost audio focus', () => {
    const id = audioFocus.get();
    if (id && !hasNode((shapeId) => editor.getShape(shapeId as TLShapeId), id)) audioFocus.set(null);
  });
}

/** Moves the camera to what's focused, or to the macro on this canvas that it's in. */
export function centerOnFocus(editor: Editor) {
  const id = audioFocus.get()?.split('/')[0] as TLShapeId | undefined;
  const bounds = id && editor.getShapePageBounds(id);
  if (bounds) editor.centerOnPoint(bounds.center, { animation: { duration: 250 } });
}
