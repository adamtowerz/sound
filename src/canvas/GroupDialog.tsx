import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useEditor, useValue, type TLShapeId } from 'tldraw';
import { notALogin } from '../ui/notALogin';
import { COLOR_COLUMNS, editedGroup, GROUP_COLORS, groupColor, groupName, isGroup, MAX_NAME, NO_COLOR } from './groupLook';

/** Names and colours a group. Changes show straight away, and all of them together are one step to undo. */
export function GroupDialog({ id }: { id: TLShapeId }) {
  const editor = useEditor();
  const group = useValue('group', () => editor.getShape(id), [editor, id]);
  const dialog = useRef<HTMLDialogElement>(null);
  const changed = useRef(false);
  const exists = isGroup(group);

  useEffect(() => {
    const el = dialog.current;
    // The group is gone, e.g. undone.
    if (!el) return void editedGroup.set(editor, null);
    editor.blur();
    el.showModal();
    el.querySelector<HTMLInputElement>('input[type="text"]')?.select();
    // The canvas's shortcuts listen on the page itself, so Backspace here would delete the group.
    const keep = (e: Event) => e.stopPropagation();
    for (const type of ['keydown', 'keyup', 'copy', 'cut', 'paste']) el.addEventListener(type, keep);
    return () => {
      for (const type of ['keydown', 'keyup', 'copy', 'cut', 'paste']) el.removeEventListener(type, keep);
      if (!editor.isDisposed) editor.focus();
    };
  }, [editor, exists]);

  if (!exists) return null;

  const change = (meta: { name?: string; color?: string }) => {
    if (!changed.current) editor.markHistoryStoppingPoint('name and color group');
    changed.current = true;
    editor.updateShape({ id, type: 'group', meta });
  };
  const current = groupColor(group);
  const clear = () => {
    change({ color: NO_COLOR.id });
    // The button goes away; without this, keys would go to the canvas.
    dialog.current?.querySelector<HTMLInputElement>('input[type="text"]')?.focus();
  };

  return createPortal(
    <dialog
      ref={dialog}
      className="group-dialog"
      aria-label="Group name and color"
      onClose={() => editedGroup.set(editor, null)}
      // The dialog's own box is all form, so a press on the dialog itself is on the backdrop.
      onPointerDown={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <form method="dialog">
        <label>
          <span>Name</span>
          <input type="text" value={groupName(group)} placeholder="Group" maxLength={MAX_NAME} {...notALogin} spellCheck={false} onChange={(e) => change({ name: e.target.value })} />
        </label>
        <fieldset>
          <legend>
            Color <span>{current.label}</span>
          </legend>
          <div className="group-colors" style={{ gridTemplateColumns: `repeat(${COLOR_COLUMNS}, 1fr)` }}>
            {GROUP_COLORS.map((c) => (
              <input key={c.id} type="radio" name="group-color" title={c.label} aria-label={c.label} checked={c.id === current.id} style={{ background: c.fill }} onChange={() => change({ color: c.id })} />
            ))}
          </div>
        </fieldset>
        <footer>
          {current !== NO_COLOR && (
            <button type="button" className="group-no-color" onClick={clear}>
              Clear color
            </button>
          )}
          <button type="submit">Done</button>
        </footer>
      </form>
    </dialog>,
    document.body,
  );
}
