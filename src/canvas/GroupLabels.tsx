import { useMemo, useRef, type PointerEvent } from 'react';
import { computed, getPointerInfo, useEditor, useQuickReactor, useValue, type TLShapeId } from 'tldraw';
import { useIsPreviewing } from '../ui/useEngine';
import { audioFocus } from './audioFocus';
import { GroupDialog } from './GroupDialog';
import { editedGroup, frameBox, groupColor, groupName, isGroup, LABEL_HEIGHT, placeLabels } from './groupLook';
import { nodeIdOf } from './scope';

const MAX_WIDTH = 200;
/** Near enough to the label's real width; measuring it would mean laying out the page on every frame. */
const widthOf = (name: string) => Math.min(MAX_WIDTH, 16 + name.length * 7);
/** Room for "Solo" or "Focus", whether or not it's there, so labels don't jump about as things are selected. */
const BADGE_WIDTH = 42;
const shownName = (name: string) => name || 'Group';

/** Every group's label, over the canvas: the same size at any zoom, and never behind a module. */
export function GroupLabels() {
  const editor = useEditor();
  const list = useMemo(
    () =>
      computed<TLShapeId[]>('groups', () => editor.getCurrentPageShapes().filter(isGroup).map((g) => g.id), {
        isEqual: (a, b) => a.join() === b.join(),
      }),
    [editor],
  );
  const groups = useValue(list);
  const edited = useValue('edited group', () => editedGroup.get(editor), [editor]);
  const labels = useRef(new Map<TLShapeId, HTMLElement>());

  // Moved directly, in step with the canvas, rather than by rendering.
  useQuickReactor(
    'place group labels',
    () => {
      const spots = list.get().flatMap((id) => {
        const group = editor.getShape(id);
        if (!isGroup(group)) return [];
        const corner = editor.getShapePageTransform(id).applyToPoint(frameBox(editor, id).point);
        const { x, y } = editor.pageToViewport(corner);
        return [{ id, x, y, width: widthOf(shownName(groupName(group))) + BADGE_WIDTH, depth: editor.getShapeAncestors(id).length }];
      });
      const tops = placeLabels(spots);
      for (const { id, x } of spots) {
        const label = labels.current.get(id);
        if (label) label.style.transform = `translate(${x}px, ${tops.get(id)}px)`;
      }
    },
    [editor, list, groups],
  );

  return (
    <>
      {groups.map((id) => (
        <GroupLabel key={id} id={id} place={(el) => void (el ? labels.current.set(id, el) : labels.current.delete(id))} />
      ))}
      {edited && <GroupDialog key={edited} id={edited} />}
    </>
  );
}

/** Works as a handle: click to select the group, drag to move it, double-click to name and colour it. */
function GroupLabel({ id, place }: { id: TLShapeId; place(el: HTMLElement | null): void }) {
  const editor = useEditor();
  const group = useValue('group', () => editor.getShape(id), [editor, id]);
  const selected = useValue('group selected', () => editor.getSelectedShapeIds().includes(id), [editor, id]);
  const nodeId = nodeIdOf(editor, id);
  const focused = useValue('group focused', () => audioFocus.get() === nodeId, [nodeId]);
  const previewing = useIsPreviewing(nodeId);
  const badge = focused ? 'Focus' : previewing ? 'Solo' : null;
  const pressed = useRef({ time: -Infinity, x: 0, y: 0 });
  if (!isGroup(group)) return null;

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.button === 1) return;
    // Straight to this group, even if it's inside another.
    if (!e.shiftKey && !selected) {
      editor.markHistoryStoppingPoint('select group');
      editor.select(id);
    }
    if (e.button !== 0) return;
    const last = pressed.current;
    pressed.current = { time: e.timeStamp, x: e.clientX, y: e.clientY };
    if (e.timeStamp - last.time < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 5) {
      e.preventDefault();
      editedGroup.set(editor, id);
      return;
    }
    // The canvas takes it from here, as if the group itself had been pressed.
    editor.focus();
    editor.getContainer().querySelector('.tl-canvas')?.setPointerCapture(e.pointerId);
    editor.dispatch({ type: 'pointer', target: 'shape', shape: group, name: 'pointer_down', ...getPointerInfo(editor, e.nativeEvent) });
  };

  const { fill, ink } = groupColor(group);
  return (
    <div
      ref={place}
      className={`group-label ${selected ? 'selected' : ''} ${focused ? 'focused' : ''}`}
      style={{ background: fill, color: ink, height: LABEL_HEIGHT }}
      title="Double-click to name and color"
      onPointerDown={onPointerDown}
    >
      <span style={{ maxWidth: MAX_WIDTH - 14 }}>{shownName(groupName(group))}</span>
      {badge && <b>{badge}</b>}
    </div>
  );
}
