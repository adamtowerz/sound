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

