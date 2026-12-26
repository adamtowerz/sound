import { useEditor, useValue } from 'tldraw';
import { engine } from '../audio/engine';
import { audioFocus, centerOnFocus } from '../canvas/audioFocus';
import { useEngineStatus } from './useEngine';

/** Browsers only allow audio after a user gesture, so the engine starts from a click. */
export function StartOverlay() {
  const status = useEngineStatus();
  if (status !== 'idle' && status !== 'starting' && status !== 'error') return null;

  return (
    <div className="start-overlay" onPointerDown={(e) => e.stopPropagation()}>
      <button className="start-button" onClick={() => engine.start()} disabled={status === 'starting'}>
        {status === 'starting' ? 'Starting…' : 'Start audio'}
      </button>
      {status === 'error' && <p>Audio failed to start. See the console for details.</p>}
      <p className="hint">
        Wire modules together. Whatever reaches <b>Output</b> plays; selecting a module or a group solos it.
      </p>
    </div>
  );
}

/** Turns audio on and off; while something has audio focus, shows that instead and leads to it. */
export function AudioToggle() {
  const editor = useEditor();
  const status = useEngineStatus();
  const focused = useValue('audio focused', () => audioFocus.get() !== null, []);
  if (status !== 'running' && status !== 'suspended') return null;
  const running = status === 'running';
  if (running && focused) {
    return (
      <button className="audio-toggle focused" title="Go to what's focused" onPointerDown={(e) => e.stopPropagation()} onClick={() => centerOnFocus(editor)}>
        ● Audio focused
      </button>
    );
  }
  return (
    <button
      className={`audio-toggle ${running ? 'on' : ''}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => (running ? engine.suspend() : engine.start())}
    >
      {running ? '● Audio on' : '○ Audio off'}
    </button>
  );
}
