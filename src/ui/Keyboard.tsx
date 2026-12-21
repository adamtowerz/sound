import { useCallback, useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';

// Computer keys, laid out like a piano: the A row is white keys, W row black.
const KEY_MAP: Record<string, number> = {
  a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14,
};
const BLACK = new Set([1, 3, 6, 8, 10]);
const SPAN = 24;

interface Props {
  nodeId: string;
  octave: number;
  /** Listen to the computer keyboard only while the node is selected. */
  listen: boolean;
}

export function Keyboard({ nodeId, octave, listen }: Props) {
  const base = 12 * (octave + 1); // MIDI note of C in this octave
  const [held, setHeld] = useState<ReadonlySet<number>>(new Set());
  const heldRef = useRef(new Set<number>());

  const noteOn = useCallback(
    (note: number) => {
      if (heldRef.current.has(note)) return;
      heldRef.current.add(note);
      setHeld(new Set(heldRef.current));
      engine.emit(nodeId, 'notes', { type: 'noteOn', note, velocity: 1, time: engine.now() });
    },
    [nodeId],
  );

  const noteOff = useCallback(
    (note: number) => {
      if (!heldRef.current.delete(note)) return;
      setHeld(new Set(heldRef.current));
      engine.emit(nodeId, 'notes', { type: 'noteOff', note, time: engine.now() });
    },
    [nodeId],
  );

  // Release everything when unmounting or changing octave, so no note hangs.
  useEffect(() => () => [...heldRef.current].forEach(noteOff), [noteOff, base]);

  useEffect(() => {
    if (!listen) return;
    const isTyping = (e: KeyboardEvent) => e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]');
    // Listening in the capture phase lets us swallow the keys before tldraw
    // sees them, since most of them are also tool shortcuts.
    const down = (e: KeyboardEvent) => {
      const offset = KEY_MAP[e.key.toLowerCase()];
      if (offset === undefined || e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      e.stopPropagation();
      if (!e.repeat) noteOn(base + offset);
    };
    const up = (e: KeyboardEvent) => {
      const offset = KEY_MAP[e.key.toLowerCase()];
      if (offset === undefined) return;
      if (!isTyping(e)) e.stopPropagation();
      noteOff(base + offset);
    };
    const blur = () => [...heldRef.current].forEach(noteOff);
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', blur);
      blur();
    };
  }, [listen, base, noteOn, noteOff]);

  const whites = Array.from({ length: SPAN + 1 }, (_, i) => i).filter((i) => !BLACK.has(i % 12));
  const whiteWidth = 100 / whites.length;

  return (
    <div className="keyboard" onPointerLeave={() => [...heldRef.current].forEach(noteOff)}>
      {Array.from({ length: SPAN + 1 }, (_, i) => {
        const note = base + i;
        const black = BLACK.has(i % 12);
        const whiteIndex = whites.indexOf(black ? i - 1 : i);
        const left = black ? (whiteIndex + 1) * whiteWidth - whiteWidth * 0.3 : whiteIndex * whiteWidth;
        return (
          <div
            key={i}
            className={`key ${black ? 'black' : 'white'} ${held.has(note) ? 'down' : ''}`}
            style={{ left: `${left}%`, width: `${black ? whiteWidth * 0.6 : whiteWidth}%` }}
            onPointerDown={(e) => {
              e.stopPropagation();
              noteOn(note);
            }}
            onPointerUp={() => noteOff(note)}
            onPointerEnter={(e) => e.buttons === 1 && noteOn(note)}
            onPointerOut={() => noteOff(note)}
          />
        );
      })}
    </div>
  );
}
