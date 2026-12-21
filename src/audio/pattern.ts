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

/**
 * A sequencer holds several patterns ("slots"), saved together with "|"
 * between them ("0+3+7,,7|12,,10"). A single pattern saved before slots
 * existed reads as slot A.
 */
export const SLOTS = 4;
export const SLOT_NAMES = ['A', 'B', 'C', 'D'] as const;

export function parseSlots(text: string): Pattern[] {
  const parts = text.split('|');
  return Array.from({ length: SLOTS }, (_, i) => parsePattern(parts[i] ?? ''));
}

export function formatSlots(slots: Pattern[]): string {
  return slots.map(formatPattern).join('|');
}

/**
 * The slot a note selects, by pitch class: C plays A, C♯ plays B, D plays C,
 * D♯ plays D (and on round again). So any note source can choose patterns:
 * an Arranger, another Sequencer's bottom rows, or Keys played live.
 */
export function slotOfNote(note: number): number {
  return (((note % 12) + 12) % 12) % SLOTS;
}
