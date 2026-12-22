import { engine } from '../audio/engine';
import { usePlayhead } from './SequencerGrid';
import { useEngineStatus } from './useEngine';

/** The Clock's band: play/stop, the position as bar.beat.sixteenth, and a light per sixteenth of the bar. */
export function ClockView({ nodeId }: { nodeId: string }) {
  const status = useEngineStatus();
  const { playing, step: tick } = usePlayhead(nodeId);
  const t = playing && tick !== undefined ? tick : 0;
  const position = playing ? `${Math.floor(t / 16) + 1}.${Math.floor((t % 16) / 4) + 1}.${(t % 4) + 1}` : '—.—.—';

  return (
    <div className="clock">
      <div className="clock-top">
        <button
          className={`transport-button ${playing ? 'playing' : ''}`}
          disabled={status !== 'running'}
          onClick={() => engine.command(nodeId, playing ? 'stop' : 'play')}
        >
          {playing ? '■ Stop' : '▶ Play'}
        </button>
        <span className="clock-position">{position}</span>
      </div>
      <div className="clock-ticks">
        {Array.from({ length: 16 }, (_, i) => (
          <span key={i} className={[playing && t % 16 === i && 'on', i % 4 === 0 && 'beat'].filter(Boolean).join(' ')} />
        ))}
      </div>
    </div>
  );
}
