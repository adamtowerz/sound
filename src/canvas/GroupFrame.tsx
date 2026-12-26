import { useMemo } from 'react';
import { computed, useEditor, useValue, type Box, type Editor, type TLShape } from 'tldraw';
import { frameBox, groupColor } from './groupLook';

/**
 * Makes tldraw's groups ours: always one size and upright, as modules are, with
 * a frame that's always there. tldraw doesn't allow replacing its group shape,
 * only adjusting it.
 */
export function adjustGroups(editor: Editor) {
  const util = editor.getShapeUtil('group');
  util.canResize = () => false;
  util.hideResizeHandles = () => true;
  util.hideRotateHandle = () => true;
  util.component = (group) => <GroupFrame group={group} />;
  util.getIndicatorPath = (group) => {
    const { x, y, w, h } = frameBox(editor, group.id);
    const path = new Path2D();
    path.roundRect(x, y, w, h, 3);
    return path;
  };
}

const near = (a: Box, b: Box) => (['x', 'y', 'w', 'h'] as const).every((k) => Math.abs(a[k] - b[k]) < 0.01);

function GroupFrame({ group }: { group: TLShape<'group'> }) {
  const editor = useEditor();
  // Cables inside are measured from the page, so moving a group changes its size by a rounding error, which isn't worth repainting it for.
  const frame = useMemo(() => computed('group frame', () => frameBox(editor, group.id), { isEqual: near }), [editor, group.id]);
  const box = useValue(frame);
  // As thin on screen at any zoom.
  const line = useValue('group line', () => 1.25 / editor.getEfficientZoomLevel(), [editor]);
  const { fill } = groupColor(group);
  return <div className="group-frame" style={{ left: box.x, top: box.y, width: box.w, height: box.h, borderWidth: line, color: fill }} />;
}
