import { Tldraw, type Editor, type TLComponents } from 'tldraw';
import { dropLostFocus } from './canvas/audioFocus';
import { canvasProps } from './canvas/canvasProps';
import { addPatch, PATCHES } from './canvas/patches';
import { setUpCanvas } from './canvas/setUpCanvas';
import { syncEngine } from './canvas/syncEngine';
import { AudioToggle, StartOverlay } from './ui/AudioStatus';
import { MacroEditors } from './ui/MacroEditor';
import { Palette } from './ui/Palette';

const components: TLComponents = { ...canvasProps.components, SharePanel: AudioToggle };

function onMount(editor: Editor) {
  const cleanUp = setUpCanvas(editor);
  if (!editor.getCurrentPageShapes().some((s) => s.type === 'module')) {
    addPatch(editor, PATCHES[0]);
    editor.clearHistory();
  }
  const stopSync = syncEngine(editor);
  const stopFocus = dropLostFocus(editor);
  if (import.meta.env.DEV) Object.assign(window, { editor });
  return () => {
    stopFocus();
    stopSync();
    cleanUp();
  };
}

export function App() {
  return (
    <div className="app">
      <Tldraw persistenceKey="sound" {...canvasProps} components={components} onMount={onMount}>
        <Palette />
        <StartOverlay />
      </Tldraw>
      <MacroEditors />
    </div>
  );
}
