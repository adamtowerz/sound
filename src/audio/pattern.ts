/**
 * A step pattern: for each step, a semitone offset above the sequencer's base
 * note, or null for a rest. Saved as a comma-separated string ("0,,7,12"), so
 * it can live in a module's params.
 */
export type Pattern = (number | null)[];

export const STEPS = 16;
/** One octave plus the C above. */
export const PITCHES = 13;

export function parsePattern(text: string): Pattern {
  const parts = text.split(',');
  return Array.from({ length: STEPS }, (_, i) => {
    const n = Number.parseInt(parts[i] ?? '', 10);
    return Number.isInteger(n) && n >= 0 && n < PITCHES ? n : null;
  });
}

export function formatPattern(pattern: Pattern): string {
  return pattern.map((n) => (n === null ? '' : String(n))).join(',');
}
