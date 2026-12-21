import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { formatPattern, parsePattern, PITCHES, STEPS, type Pattern } from '../audio/pattern';
import { useEngineStatus } from './useEngine';

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const BLACK = new Set([1, 3, 6, 8, 10]);

interface Props {
  nodeId: string;
  pattern: string;
  octave: number;
  onChange(pattern: string): void;
}

/**
 * Transport and piano-roll grid for the Sequencer module. Columns are steps,
 * rows are pitches (high at the top); each step holds at most one note.
 * Click or drag to paint notes; click a note again to clear it.
 */
export function SequencerGrid({ nodeId, pattern: text, octave, onChange }: Props) {
  const pattern = parsePattern(text);
  const status = useEngineStatus();
  const { playing, step: playhead } = usePlayhead(nodeId);
  // While dragging: whether we're drawing notes or erasing them.
  const paint = useRef<'draw' | 'erase' | null>(null);

  useEffect(() => {
    const end = () => (paint.current = null);
    window.addEventListener('pointerup', end);
    return () => window.removeEventListener('pointerup', end);
  }, []);

  const write = (next: Pattern, step: number) => {
    onChange(formatPattern(next));
    const offset = next[step];
    // Audition placed notes while stopped, so you hear what you're writing.
    if (offset !== null && !playing && status === 'running') {
      const note = 12 * (octave + 1) + offset;
      const now = engine.now();
      engine.emit(nodeId, 'notes', { type: 'noteOn', note, velocity: 1, time: now });
      engine.emit(nodeId, 'notes', { type: 'noteOff', note, time: now + 0.15 });
    }
  };

  const onDown = (step: number, pitch: number) => {
    const erasing = pattern[step] === pitch;
    paint.current = erasing ? 'erase' : 'draw';
    write(pattern.map((n, i) => (i === step ? (erasing ? null : pitch) : n)), step);
  };

  const onEnter = (step: number, pitch: number) => {
    if (paint.current === 'draw' && pattern[step] !== pitch) {
      write(pattern.map((n, i) => (i === step ? pitch : n)), step);
    } else if (paint.current === 'erase' && pattern[step] === pitch) {
      write(pattern.map((n, i) => (i === step ? null : n)), step);
    }
  };

  const rows = Array.from({ length: PITCHES }, (_, i) => PITCHES - 1 - i);

  return (
    <div className="sequencer">
      <div className="sequencer-transport">
        <button
          className={`transport-button ${playing ? 'playing' : ''}`}
          disabled={status !== 'running'}
          onClick={() => engine.command(nodeId, playing ? 'stop' : 'play')}
        >
          {playing ? '■ Stop' : '▶ Play'}
        </button>
        <button className="transport-button" onClick={() => onChange(formatPattern(Array(STEPS).fill(null)))}>
          Clear
        </button>
      </div>
      <div className="sequencer-grid" onPointerLeave={() => (paint.current = null)}>
        {rows.map((pitch) => (
          <div key={pitch} className={`sequencer-row ${BLACK.has(pitch % 12) ? 'black' : ''}`}>
            <span className="sequencer-note">{pitch % 12 === 0 ? `C${octave + Math.floor(pitch / 12)}` : ''}</span>
            {pattern.map((n, step) => (
              <div
                key={step}
                className={[
                  'sequencer-cell',
                  n === pitch && 'on',
                  step === playhead && 'playhead',
                  step % 4 === 0 && 'beat',
                ]
                  .filter(Boolean)
                  .join(' ')}
                title={`${NOTE_NAMES[pitch % 12]}${octave + Math.floor(pitch / 12)}, step ${step + 1}`}
                onPointerDown={(e) => {
                  if (e.button === 0) onDown(step, pitch);
                }}
                onPointerEnter={() => onEnter(step, pitch)}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Polls the engine each frame for whether the sequencer is playing and which step is sounding. */
function usePlayhead(nodeId: string) {
  const [state, setState] = useState<{ playing: boolean; step?: number }>({ playing: false });
  useEffect(() => {
    let frame = 0;
    const poll = () => {
      const s = engine.getStatus(nodeId);
      const playing = !!s?.playing;
      setState((prev) => (prev.playing === playing && prev.step === s?.step ? prev : { playing, step: s?.step }));
      frame = requestAnimationFrame(poll);
    };
    poll();
    return () => cancelAnimationFrame(frame);
  }, [nodeId]);
  return state;
}
