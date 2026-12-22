/** What the keyboard and context menu do with selected cables and clips. Each is one undo step. */
import type { Editor, TLShapeId } from 'tldraw';
import type { Point } from './cable';
import { addToClip, clipWires, getClipWires, removeFromClips } from './clips';

const ofType = (editor: Editor, type: 'wire' | 'clip') => editor.getSelectedShapes().flatMap((s) => (s.type === type ? [s.id] : []));
export const selectedWires = (editor: Editor): TLShapeId[] => ofType(editor, 'wire');
export const selectedClips = (editor: Editor): TLShapeId[] => ofType(editor, 'clip');

/** Clips the selected cables together, or into the selected clip if there's one among them. */
export function clipSelection(editor: Editor, point?: Point) {
  const wires = selectedWires(editor);
  if (!wires.length) return;
  editor.markHistoryStoppingPoint('clip cables');
  const [existing] = selectedClips(editor);
  if (existing) addToClip(editor, existing, wires);
  const clip = existing ?? clipWires(editor, wires, point);
  if (clip) editor.select(clip);
}

/** Takes the selected cables out of every clip they run through. */
export function unclipSelection(editor: Editor) {
  const wires = selectedWires(editor);
  if (!wires.length) return;
  editor.markHistoryStoppingPoint('unclip cables');
  removeFromClips(editor, wires);
}

export function turnClips(editor: Editor) {
  const clips = selectedClips(editor);
  if (!clips.length) return;
  editor.markHistoryStoppingPoint('turn clip');
  for (const id of clips) {
    const clip = editor.getShape(id);
    if (clip && editor.isShapeOfType(clip, 'clip')) editor.updateShape({ id, type: 'clip', props: { axis: clip.props.axis === 'horizontal' ? 'vertical' : 'horizontal' } });
  }
}

export function renameClip(editor: Editor) {
  const [id] = selectedClips(editor);
  if (!id) return;
  editor.setEditingShape(id);
  editor.setCurrentTool('select.editing_shape', { target: 'shape', shape: editor.getShape(id)! });
}

export function selectClipCables(editor: Editor) {
  editor.setSelectedShapes(selectedClips(editor).flatMap((id) => getClipWires(editor, id)));
}
