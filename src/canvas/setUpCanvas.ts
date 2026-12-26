import { computed, react, type Editor } from 'tldraw';
import { engine } from '../audio/engine';
import { watchView } from '../ui/frames';
import { audioFocus, canBeHeard } from './audioFocus';
import { tidyClips } from './clips';
import { adjustGroups } from './GroupFrame';
import { keepCablesSettled } from './groups';
import { keepWiresAtBottom } from './keepWiresAtBottom';
import { PointingPort } from './PointingPort';
import { blockExternalContent } from './restrictTldraw';
import { canvases, nodeIdOf, setScope } from './scope';

/** What every canvas needs, the document's own or a macro's (whose modules the engine knows by `prefix`). */
export function setUpCanvas(editor: Editor, prefix = ''): () => void {
  setScope(editor, prefix);
  editor.user.updateUserPreferences({ colorScheme: 'dark' });
  blockExternalContent(editor);
  adjustGroups(editor);
  // Wires are dragged out of ports via a custom state on the select tool.
  // (Guarded because React's StrictMode mounts twice in development.)
  if (!editor.getStateDescendant('select.pointing_port')) {
    editor.getStateDescendant('select')!.addChild(PointingPort);
  }

  const modulesInView = computed('modules in view', () => {
    const culled = editor.getCulledShapes();
    return editor.getCurrentPageShapes().filter((s) => s.type === 'module' && !culled.has(s.id)).length;
  });
  const stopWatching = watchView({
    prefix,
    culled: () => editor.getCulledShapes(),
    modules: () => modulesInView.get(),
    zoom: () => editor.getZoomLevel(),
    moving: () => editor.getCameraState() === 'moving',
  });
  canvases.update((all) => [...all, editor]);

  const cleanups = [
    stopWatching,
    () => canvases.update((all) => all.filter((e) => e !== editor)),
    keepCablesSettled(editor),
    keepWiresAtBottom(editor),
    tidyClips(editor),
    // Preview (solo) what has audio focus; without that, the module or group
    // that's selected, when it's the only thing, on the canvas in use.
    react('sync preview', () => {
      if (canvases.get().at(-1) !== editor) return;
      const focus = audioFocus.get();
      if (focus) return engine.setPreview(focus);
      const only = editor.getOnlySelectedShape();
      engine.setPreview(only && canBeHeard(only) ? nodeIdOf(editor, only.id) : null);
    }),
  ];
  return () => cleanups.forEach((c) => c());
}
