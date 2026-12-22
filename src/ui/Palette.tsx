import type { PointerEvent as ReactPointerEvent } from 'react';
import { createShapeId, useEditor, type Editor, type TLPointerEventInfo, type TLShapeId, type VecLike } from 'tldraw';
import { MODULES } from '../audio/modules';
import type { ModuleCategory } from '../audio/types';
import { defaultParams } from '../audio/util';
import { getModuleLayout } from '../canvas/layout';
import { addPatch, PATCHES } from '../canvas/patches';

const GROUPS: { category: ModuleCategory; label: string }[] = [
  { category: 'source', label: 'Sources' },
  { category: 'modulator', label: 'Modulators' },
  { category: 'processor', label: 'Processors' },
  { category: 'control', label: 'Control' },
  { category: 'output', label: 'Output' },
];

/** Click to add a module at the centre of the view, or drag it onto the canvas. Patches are added whole. */
export function Palette() {
  const editor = useEditor();

  return (
    <aside className="palette" onPointerDown={(e) => e.stopPropagation()}>
      {GROUPS.map((g) => (
        <section key={g.category}>
          <h3>{g.label}</h3>
          {MODULES.filter((m) => m.category === g.category).map((m) => (
            <button
              key={m.type}
              className={`palette-item cat-${m.category}`}
              title={m.description}
              onPointerDown={(e) => dragToCreate(editor, e, m.type)}
            >
              {m.label}
            </button>
          ))}
        </section>
      ))}
      <section>
        <h3>Patches</h3>
        {PATCHES.map((patch) => (
          <button
            key={patch.id}
            className="palette-item patch"
            title={`${patch.description} Added below what’s on the canvas.`}
            onClick={() => {
              editor.markHistoryStoppingPoint('add patch');
              addPatch(editor, patch);
            }}
          >
            {patch.label}
          </button>
        ))}
      </section>
    </aside>
  );
}

function createModule(editor: Editor, id: TLShapeId, type: string, center: VecLike) {
  const def = MODULES.find((m) => m.type === type)!;
  editor.createShape({
    id,
    type: 'module',
    x: center.x - getModuleLayout(type).width / 2,
    y: center.y - getModuleLayout(type).height / 2,
    props: { moduleType: type, params: defaultParams(def) },
  });
  editor.select(id);
}

/**
 * Pointer handling for palette items: a click drops the module in the middle
 * of the view; a drag creates it under the pointer and hands it to tldraw's
 * translate interaction, so it follows the cursor until released.
 * Adapted from tldraw's workflow starter kit (MIT).
 */
function dragToCreate(editor: Editor, down: ReactPointerEvent, type: string) {
  if (down.button !== 0) return;
  down.preventDefault();
  const el = down.currentTarget as HTMLElement;
  el.setPointerCapture(down.pointerId);
  let dragging = false;

  const cleanUp = () => {
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    if (el.hasPointerCapture(down.pointerId)) el.releasePointerCapture(down.pointerId);
  };

  const onMove = (move: PointerEvent) => {
    const dx = move.clientX - down.clientX;
    const dy = move.clientY - down.clientY;
    if (dragging || dx * dx + dy * dy < editor.options.dragDistanceSquared * 2) return;
    dragging = true;
    cleanUp();

    const id = createShapeId();
    const markId = editor.markHistoryStoppingPoint('create module');
    const screen = { x: move.clientX, y: move.clientY };
    createModule(editor, id, type, editor.screenToPage(screen));

    const info: TLPointerEventInfo = {
      type: 'pointer',
      name: 'pointer_down',
      target: 'shape',
      shape: editor.getShape(id)!,
      point: screen,
      pointerId: move.pointerId,
      button: 0,
      isPen: move.pointerType === 'pen',
      shiftKey: move.shiftKey,
      altKey: move.altKey,
      ctrlKey: move.ctrlKey,
      metaKey: move.metaKey,
      accelKey: move.ctrlKey || move.metaKey,
    };
    editor._flushEventForTick(info);
    editor.inputs.setIsDragging(true);
    editor.setCurrentTool('select.translating', {
      ...info,
      isCreating: true,
      creatingMarkId: markId,
      onInteractionEnd: 'select',
    });
    // Let the canvas receive the rest of this pointer's events.
    (document.querySelector('.tl-canvas') as HTMLElement | null)?.setPointerCapture(down.pointerId);
  };

  const onUp = () => {
    cleanUp();
    if (!dragging) {
      editor.markHistoryStoppingPoint('create module');
      createModule(editor, createShapeId(), type, editor.getViewportPageBounds().center);
    }
  };

  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
}
