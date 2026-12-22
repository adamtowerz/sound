/**
 * A step pattern: for each step, the semitone offsets above the sequencer's
 * base note that sound together (one for a melody note, several for a chord,
 * none for a rest). Saved as a comma-separated string of steps, with a
 * step's notes joined by "+" ("0+3+7,,7,12"), so it can live in a module's
 * params. Patterns saved before chords existed ("0,,7") read the same way.
 */
export type Step = number[];
export type Pattern = Step[];

export const STEPS = 16;
/** One octave plus the C above. */
export const PITCHES = 13;

export function parsePattern(text: string): Pattern {
  const parts = text.split(',');
  return Array.from({ length: STEPS }, (_, i) => {
    const notes = (parts[i] ?? '')
      .split('+')
      .map((s) => (s.trim() === '' ? NaN : Number(s)))
      .filter((n) => Number.isInteger(n) && n >= 0 && n < PITCHES);
    return [...new Set(notes)].sort((a, b) => a - b);
  });
}

export function formatPattern(pattern: Pattern): string {
  return pattern.map((step) => [...step].sort((a, b) => a - b).join('+')).join(',');
}

/** The step with `pitch` added, or removed if it's already there. */
export function toggleNote(step: Step, pitch: number): Step {
  return step.includes(pitch) ? step.filter((n) => n !== pitch) : [...step, pitch].sort((a, b) => a - b);
}

/** A note in a sequencer's pattern: its pitch, and how many steps it lasts. */
export interface Note {
  pitch: number;
  length: number;
}
/** For each step, the notes that start there. */
export type NotePattern = Note[][];

/**
 * A sequencer's pattern is a step pattern whose notes can carry a length in
 * steps: "0:4+7" is a root held for four steps under a one-step fifth. A
 * note can run past the last step into the next loop.
 */
export function parseNotes(text: string): NotePattern {
  const parts = text.split(',');
  return Array.from({ length: STEPS }, (_, i) => {
    const notes = new Map<number, Note>();
    for (const item of (parts[i] ?? '').split('+')) {
      if (item.trim() === '') continue;
      const [pitch, length = 1] = item.split(':').map(Number);
      if (!Number.isInteger(pitch) || pitch < 0 || pitch >= PITCHES) continue;
      notes.set(pitch, { pitch, length: Math.min(STEPS, Math.max(1, Math.round(length) || 1)) });
    }
    return [...notes.values()].sort((a, b) => a.pitch - b.pitch);
  });
}

export function formatNotes(pattern: NotePattern): string {
  return pattern
    .map((step) =>
      [...step]
        .sort((a, b) => a.pitch - b.pitch)
        .map((n) => (n.length > 1 ? `${n.pitch}:${n.length}` : n.pitch))
        .join('+'),
    )
    .join(',');
}

/** The longest a note starting at `step` can be before it meets the next one at its pitch (itself, a loop later, at most). */
export function maxLength(pattern: NotePattern, step: number, pitch: number): number {
  for (let d = 1; d < STEPS; d++) if (pattern[(step + d) % STEPS].some((n) => n.pitch === pitch)) return d;
  return STEPS;
}

/** The pattern with a note set at `step` (replacing one there at its pitch), as long as it fits; earlier notes running into it are cut short. */
export function setNote(pattern: NotePattern, step: number, note: Note): NotePattern {
  const next = pattern.map((notes, i) => (i === step ? [...notes.filter((n) => n.pitch !== note.pitch), note] : notes));
  return next.map((notes, i) => notes.map((n) => (n.pitch === note.pitch ? { ...n, length: Math.min(n.length, maxLength(next, i, n.pitch)) } : n)));
}

export function removeNote(pattern: NotePattern, step: number, pitch: number): NotePattern {
  return pattern.map((notes, i) => (i === step ? notes.filter((n) => n.pitch !== pitch) : notes));
}
