import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { formatPattern, parsePattern, PITCHES, STEPS, toggleNote } from '../audio/pattern';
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
 * Piano-roll grid for the Sequencer module. Columns are steps, rows are
 * pitches (high at the top). A step can hold several notes, which play
 * together as a chord. Click a cell to add a note, click it again to remove
 * it; drag to paint (or erase, if the drag started on a note).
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

  const setCell = (step: number, pitch: number, on: boolean) => {
    if (pattern[step].includes(pitch) === on) return;
    const next = pattern.map((notes, i) => (i === step ? toggleNote(notes, pitch) : notes));
    onChange(formatPattern(next));
    // Audition what you're writing while stopped: the whole chord at that step.
    if (on && !playing && status === 'running') {
      const now = engine.now();
      for (const offset of next[step]) {
        const note = 12 * (octave + 1) + offset;
        engine.emit(nodeId, 'notes', { type: 'noteOn', note, velocity: 1, time: now });
        engine.emit(nodeId, 'notes', { type: 'noteOff', note, time: now + 0.2 });
      }
    }
  };

  const onDown = (step: number, pitch: number) => {
    const erasing = pattern[step].includes(pitch);
    paint.current = erasing ? 'erase' : 'draw';
    setCell(step, pitch, !erasing);
  };

  const onEnter = (step: number, pitch: number) => {
    if (paint.current) setCell(step, pitch, paint.current === 'draw');
  };

  const rows = Array.from({ length: PITCHES }, (_, i) => PITCHES - 1 - i);
  const head = playing ? playhead : undefined;

  return (
    <div className="sequencer">
      <div className="sequencer-transport">
        <span className="transport-spacer" />
        <button className="transport-button" onClick={() => onChange(formatPattern(Array.from({ length: STEPS }, () => [])))}>
          Clear
        </button>
      </div>
      <div className="sequencer-grid" onPointerLeave={() => (paint.current = null)}>
        {rows.map((pitch) => (
          <div key={pitch} className={`sequencer-row ${BLACK.has(pitch % 12) ? 'black' : ''}`}>
            <span className="sequencer-note">{pitch % 12 === 0 ? `C${octave + Math.floor(pitch / 12)}` : ''}</span>
            {pattern.map((notes, step) => (
              <div
                key={step}
                className={['sequencer-cell', notes.includes(pitch) && 'on', step === head && 'playhead', step % 4 === 0 && 'beat']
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

/** Polls the engine each frame for whether a stepper is running, which step is sounding, and (for an Arranger) which lanes, as a bit mask. */
export function usePlayhead(nodeId: string) {
  const [state, setState] = useState<{ playing: boolean; step?: number; lanes?: number }>({ playing: false });
  useEffect(() => {
    let frame = 0;
    const poll = () => {
      const s = engine.getStatus(nodeId);
      const next = { playing: !!s?.playing, step: s?.step, lanes: s?.values?.lanes };
      setState((prev) => (prev.playing === next.playing && prev.step === next.step && prev.lanes === next.lanes ? prev : next));
      frame = requestAnimationFrame(poll);
    };
    poll();
    return () => cancelAnimationFrame(frame);
  }, [nodeId]);
  return state;
}
