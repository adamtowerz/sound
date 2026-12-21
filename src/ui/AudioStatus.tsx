import { engine } from '../audio/engine';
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
        Wire modules together. Whatever reaches <b>Output</b> plays; selecting a module solos it.
      </p>
    </div>
  );
}

export function AudioToggle() {
  const status = useEngineStatus();
  if (status !== 'running' && status !== 'suspended') return null;
  const running = status === 'running';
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
