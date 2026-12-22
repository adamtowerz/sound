import { computed, Tldraw, type Editor, type TLComponents } from 'tldraw';
import { ClipShapeUtil } from './canvas/ClipShapeUtil';
import { ClipBindingUtil, tidyClips } from './canvas/clips';
import { ContextMenu } from './canvas/ContextMenu';
import { keepWiresAtBottom } from './canvas/keepWiresAtBottom';
import { ModuleShapeUtil } from './canvas/ModuleShapeUtil';
import { addPatch, PATCHES } from './canvas/patches';
import { PointingPort } from './canvas/PointingPort';
import { blockExternalContent, overrides } from './canvas/restrictTldraw';
import { syncEngine } from './canvas/syncEngine';
import { WireBindingUtil } from './canvas/WireBindingUtil';
import { WireShapeUtil } from './canvas/WireShapeUtil';
import { watchView } from './ui/frames';
import { AudioToggle, StartOverlay } from './ui/AudioStatus';
import { Palette } from './ui/Palette';

const shapeUtils = [ModuleShapeUtil, WireShapeUtil, ClipShapeUtil];
const bindingUtils = [WireBindingUtil, ClipBindingUtil];

// Only modules, wires and clips live on the canvas, so there's no tool toolbar, no
// style panel, and no page menu (see canvas/restrictTldraw.ts).
const components: TLComponents = {
  SharePanel: AudioToggle,
  ContextMenu,
  Toolbar: null,
  StylePanel: null,
  PageMenu: null,
};

function onMount(editor: Editor) {
  editor.user.updateUserPreferences({ colorScheme: 'dark' });
  blockExternalContent(editor);
  // Wires are dragged out of ports via a custom state on the select tool.
  // (Guarded because React's StrictMode mounts twice in development.)
  if (!editor.getStateDescendant('select.pointing_port')) {
    editor.getStateDescendant('select')!.addChild(PointingPort);
  }

  const modulesInView = computed('modules in view', () => {
    const culled = editor.getCulledShapes();
    return editor.getCurrentPageShapes().filter((s) => s.type === 'module' && !culled.has(s.id)).length;
  });
  watchView({
    culled: () => editor.getCulledShapes(),
    modules: () => modulesInView.get(),
    zoom: () => editor.getZoomLevel(),
    moving: () => editor.getCameraState() === 'moving',
  });

  if (!editor.getCurrentPageShapes().some((s) => s.type === 'module')) {
    addPatch(editor, PATCHES[0]);
    editor.clearHistory();
  }

  const cleanups = [keepWiresAtBottom(editor), tidyClips(editor), syncEngine(editor)];
  if (import.meta.env.DEV) Object.assign(window, { editor });
  return () => cleanups.forEach((c) => c());
}

export function App() {
  return (
    <div className="app">
      <Tldraw
        persistenceKey="sound"
        shapeUtils={shapeUtils}
        bindingUtils={bindingUtils}
        components={components}
        overrides={overrides}
        options={{ maxPages: 1, createTextOnCanvasDoubleClick: false }}
        onMount={onMount}
      >
        <Palette />
        <StartOverlay />
      </Tldraw>
    </div>
  );
}
