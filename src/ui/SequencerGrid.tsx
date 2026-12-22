import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { formatNotes, maxLength, parseNotes, PITCHES, removeNote, setNote, STEPS, type NotePattern } from '../audio/pattern';
import { useFrame } from './frames';
import { useEngineStatus } from './useEngine';

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const BLACK = new Set([1, 3, 6, 8, 10]);

interface Props {
  nodeId: string;
  pattern: string;
  octave: number;
  onChange(pattern: string): void;
}

/** A drag in progress: sizing a note, or (Shift) painting and erasing one-step notes. */
type Drag =
  | { mode: 'size'; step: number; pitch: number; moved: boolean; added: boolean; /** Columns to add: a loop, when the edge had wrapped round. */ wrap: number }
  | { mode: 'draw' | 'erase' };

/**
 * Piano-roll grid for the Sequencer module. Columns are steps, rows are
 * pitches (high at the top). Several notes can start on a step, and each can
 * last several. Click an empty cell to add a note, dragging right to hold it
 * for longer; drag a note's right edge to change its length (past the last
 * step, it wraps into the next loop). Click a note to remove it. Shift-drag
 * paints a run of one-step notes. Clearing the whole pattern is on the
 * module's context menu.
 */
export function SequencerGrid({ nodeId, pattern: text, octave, onChange }: Props) {
  const pattern = parseNotes(text);
  const status = useEngineStatus();
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [sizing, setSizing] = useState(false);
  // Drags outlive a render, so they read the newest pattern and callback from here.
  const latest = useRef({ text, onChange });
  latest.current = { text, onChange };

  const write = (next: NotePattern) => {
    const formatted = formatNotes(next);
    if (formatted === latest.current.text) return;
    latest.current.text = formatted;
    latest.current.onChange(formatted);
  };

  const remove = (step: number, pitch: number) => write(removeNote(parseNotes(latest.current.text), step, pitch));

  const add = (step: number, pitch: number) => {
    const next = setNote(parseNotes(latest.current.text), step, { pitch, length: 1 });
    write(next);
    // Audition what you're writing while stopped: everything that starts on that step.
    if (engine.getStatus(nodeId)?.playing || status !== 'running') return;
    const now = engine.now();
    const notes = next[step].map((n) => 12 * (octave + 1) + n.pitch);
    for (const note of notes) engine.emit(nodeId, 'notes', { type: 'noteOn', note, velocity: 1, time: now });
    for (const note of notes) engine.emit(nodeId, 'notes', { type: 'noteOff', note, time: now + 0.2 });
  };

  useEffect(() => {
    /** The column under the pointer; past the right edge it keeps counting. */
    const column = (x: number) => {
      const cells = grid.current?.querySelector('.sequencer-row')?.querySelectorAll('.sequencer-cell');
      if (!cells?.length) return 0;
      const left = cells[0].getBoundingClientRect().left;
      return Math.floor(((x - left) / (cells[cells.length - 1].getBoundingClientRect().right - left)) * STEPS);
    };
    const move = (e: globalThis.PointerEvent) => {
      const d = drag.current;
      if (d?.mode !== 'size') return;
      const current = parseNotes(latest.current.text);
      const note = current[d.step].find((n) => n.pitch === d.pitch);
      if (!note) return;
      const length = Math.min(maxLength(current, d.step, d.pitch), Math.max(1, column(e.clientX) + d.wrap - d.step + 1));
      // An edge can be grabbed a little outside its column, so wait for a real change.
      if (length === note.length) return;
      d.moved = true;
      write(setNote(current, d.step, { ...note, length }));
    };
    const end = (e: globalThis.PointerEvent) => {
      const d = drag.current;
      drag.current = null;
      setSizing(false);
      // Pressing an existing note's edge without dragging it is a click on the note.
      if (e.type === 'pointerup' && d?.mode === 'size' && !d.moved && !d.added) remove(d.step, d.pitch);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, []);

  const size = (step: number, pitch: number, added: boolean, wrap = 0) => {
    drag.current = { mode: 'size', step, pitch, moved: false, added, wrap };
    setSizing(true);
  };

  const rows = Array.from({ length: PITCHES }, (_, i) => PITCHES - 1 - i);

  // The playhead moves several times a second, so it's marked on the cells and
  // notes directly instead of rendering the whole grid again for each step.
  const head = useRef<number | undefined>(undefined);
  const markPlayhead = () => {
    const el = grid.current;
    if (!el) return;
    for (const marked of el.querySelectorAll('.playhead')) marked.classList.remove('playhead');
    const step = head.current;
    if (step === undefined) return;
    for (const cell of el.querySelectorAll(`.sequencer-cell[data-step="${step}"]`)) cell.classList.add('playhead');
    for (const bar of el.querySelectorAll<HTMLElement>('.sequencer-bar')) {
      if ((step - Number(bar.dataset.step) + STEPS) % STEPS < Number(bar.dataset.length)) bar.classList.add('playhead');
    }
  };
  useFrame(nodeId, () => {
    const s = engine.getStatus(nodeId);
    const step = s?.playing ? s.step : undefined;
    if (step === head.current) return;
    head.current = step;
    markPlayhead();
  });
  // Rendering (an edited pattern) replaces notes, so mark them again.
  useLayoutEffect(markPlayhead);

  return (
    <div className={`sequencer ${sizing ? 'sizing' : ''}`}>
      <div className="sequencer-grid" ref={grid}>
        {rows.map((pitch) => (
          <div key={pitch} className={`sequencer-row ${BLACK.has(pitch % 12) ? 'black' : ''}`}>
            <span className="sequencer-note">{pitch % 12 === 0 ? `C${octave + Math.floor(pitch / 12)}` : ''}</span>
            {pattern.map((_, step) => (
              <div
                key={step}
                className={step % 4 === 0 ? 'sequencer-cell beat' : 'sequencer-cell'}
                data-step={step}
                style={{ gridColumn: step + 2 }}
                title={`${NOTE_NAMES[pitch % 12]}${octave + Math.floor(pitch / 12)}, step ${step + 1}`}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  add(step, pitch);
                  if (e.shiftKey) drag.current = { mode: 'draw' };
                  else size(step, pitch, true);
                }}
                onPointerEnter={() => drag.current?.mode === 'draw' && add(step, pitch)}
              />
            ))}
            {pattern.flatMap((notes, step) =>
              notes
                .filter((n) => n.pitch === pitch)
                .flatMap(({ length }) => {
                  // A note running past the last step is drawn in two parts, the second from step 1.
                  const first = Math.min(length, STEPS - step);
                  const parts = [{ from: step, span: first }];
                  if (length > first) parts.push({ from: 0, span: length - first });
                  return parts.map(({ from, span }, i) => (
                    <div
                      key={`${step}-${i}`}
                      className={['sequencer-bar', from % 4 === 0 && 'beat', i > 0 && 'wrapped'].filter(Boolean).join(' ')}
                      data-step={step}
                      data-length={length}
                      style={{ gridColumn: `${from + 2} / span ${span}` }}
                      title={`${NOTE_NAMES[pitch % 12]}${octave + Math.floor(pitch / 12)}, step ${step + 1}, ${length} ${length === 1 ? 'step' : 'steps'}. Drag the right edge to change its length`}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        drag.current = { mode: 'erase' };
                        remove(step, pitch);
                      }}
                      onPointerEnter={() => drag.current?.mode === 'erase' && remove(step, pitch)}
                    >
                      {i === parts.length - 1 && (
                        <span
                          className="sequencer-edge"
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            size(step, pitch, false, i > 0 ? STEPS : 0);
                          }}
                        />
                      )}
                    </div>
                  ));
                }),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Polls the engine each frame for whether a stepper is running, which step is sounding, and (for an Arranger) which lanes, as a bit mask. */
export function usePlayhead(nodeId: string) {
  const [state, setState] = useState<{ playing: boolean; step?: number; lanes?: number }>({ playing: false });
  const shown = useRef(state);
  useFrame(nodeId, () => {
    const s = engine.getStatus(nodeId);
    const next = { playing: !!s?.playing, step: s?.step, lanes: s?.values?.lanes };
    const prev = shown.current;
    if (prev.playing === next.playing && prev.step === next.step && prev.lanes === next.lanes) return;
    shown.current = next;
    setState(next);
  });
  return state;
}
