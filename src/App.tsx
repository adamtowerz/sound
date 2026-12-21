import { DefaultStylePanel, Tldraw, useEditor, useValue, type Editor, type TLComponents } from 'tldraw';
import { createDemoPatch } from './canvas/demoPatch';
import { keepWiresAtBottom } from './canvas/keepWiresAtBottom';
import { ModuleShapeUtil } from './canvas/ModuleShapeUtil';
import { PointingPort } from './canvas/PointingPort';
import { syncEngine } from './canvas/syncEngine';
import { WireBindingUtil } from './canvas/WireBindingUtil';
import { WireShapeUtil } from './canvas/WireShapeUtil';
import { AudioToggle, StartOverlay } from './ui/AudioStatus';
import { Palette } from './ui/Palette';

const shapeUtils = [ModuleShapeUtil, WireShapeUtil];
const bindingUtils = [WireBindingUtil];

const components: TLComponents = {
  SharePanel: AudioToggle,
  // Modules and wires have no tldraw styles, so only show the style panel for
  // ordinary tldraw shapes (notes, drawings, text) and drawing tools.
  StylePanel: function StylePanel() {
    const editor = useEditor();
    const show = useValue(
      'show style panel',
      () => !editor.isIn('select') || editor.getSelectedShapes().some((s) => s.type !== 'module' && s.type !== 'wire'),
      [editor],
    );
    return show ? <DefaultStylePanel /> : null;
  },
};

function onMount(editor: Editor) {
  editor.user.updateUserPreferences({ colorScheme: 'dark' });
  // Wires are dragged out of ports via a custom state on the select tool.
  // (Guarded because React's StrictMode mounts twice in development.)
  if (!editor.getStateDescendant('select.pointing_port')) {
    editor.getStateDescendant('select')!.addChild(PointingPort);
  }

  if (!editor.getCurrentPageShapes().some((s) => s.type === 'module')) {
    createDemoPatch(editor);
    // Wait a frame for the viewport to be measured, and leave room for the palette.
    requestAnimationFrame(() => {
      const bounds = editor.getCurrentPageBounds()?.clone();
      if (!bounds) return;
      bounds.x -= 200;
      bounds.w += 200;
      editor.zoomToBounds(bounds, { targetZoom: 1 });
    });
    editor.clearHistory();
  }

  const cleanups = [keepWiresAtBottom(editor), syncEngine(editor)];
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
        options={{ maxPages: 1 }}
        onMount={onMount}
      >
        <Palette />
        <StartOverlay />
      </Tldraw>
    </div>
  );
}
