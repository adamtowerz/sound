import { engine } from '../audio/engine';
import { useEngineStatus } from './useEngine';

/** Browsers only allow audio after a user gesture, so the engine starts from a click. */
export function AudioStatus() {
  const status = useEngineStatus();

  if (status === 'idle' || status === 'starting' || status === 'error') {
    return (
      <div className="start-overlay">
        <button className="start-button" onClick={() => engine.start()} disabled={status === 'starting'}>
          {status === 'starting' ? 'Starting…' : 'Start audio'}
        </button>
        {status === 'error' && <p>Audio failed to start. See the console for details.</p>}
        <p className="hint">
          Wire modules together. Whatever reaches <b>Output</b> plays; selecting a module solos it.
        </p>
      </div>
    );
  }

  const running = status === 'running';
  return (
    <button className={`audio-toggle ${running ? 'on' : ''}`} onClick={() => (running ? engine.suspend() : engine.start())}>
      {running ? '● Audio on' : '○ Audio off'}
    </button>
  );
}
