/** Working out where an oscillator's pitch has been, from what's modulating it. */

export interface Range {
  min: number;
  max: number;
  mean: number;
}

/** Steps of the pitch trace per second: fine enough to draw a kick drum's fall. */
export const PITCH_STEPS_PER_SECOND = 240;

/**
 * The most recent `count` steps of a signal, oldest first, each as the range it
 * covered. `skip` leaves out that many samples at the end, for a step that
 * isn't over yet. If the buffer doesn't go back that far, its oldest step stands in.
 */
export function recentSteps(samples: Float32Array, stepLength: number, count: number, skip = 0): Range[] {
  const end = samples.length - skip;
  const available = Math.floor(end / stepLength);
  const steps: Range[] = [];
  for (let k = count; k > 0; k--) {
    const from = Math.floor(end - Math.min(k, available) * stepLength);
    const to = Math.floor(from + stepLength);
    let [min, max, sum] = [Infinity, -Infinity, 0];
    for (let i = from; i < to; i++) {
      min = Math.min(min, samples[i]);
      max = Math.max(max, samples[i]);
      sum += samples[i];
    }
    steps.push({ min, max, mean: sum / (to - from) });
  }
  return steps;
}

/** Steps either side that a fast modulation is averaged over: about a twentieth of a second in all. */
const REACH = 6;
/** How far (as a ratio) the pitch has to move within a step for it to count as fast. */
const FAST = 1.06;

/**
 * Modulation at audio rates goes through its cycle in a step or a few, so the
 * steps on their own look like noise. Where the pitch keeps going back and forth
 * that fast, each step becomes the range and average of those around it. A leap
 * or a fall, like a kick drum's, goes one way, and stays sharp.
 */
export function calm(steps: (Range | undefined)[]): (Range | undefined)[] {
  const fast = steps.map((s) => !!s && s.max > Math.max(1, s.min) * FAST);
  if (!fast.includes(true)) return steps;
  return steps.map((step, i) => {
    if (!step) return step;
    const from = Math.max(0, i - REACH);
    const near = steps.slice(from, i + REACH + 1).filter((s) => !!s);
    if (fast.slice(from, i + REACH + 1).filter(Boolean).length <= near.length / 2 || turns(near) < 3) return step;
    return {
      min: Math.min(...near.map((s) => s.min)),
      max: Math.max(...near.map((s) => s.max)),
      mean: near.reduce((sum, s) => sum + s.mean, 0) / near.length,
    };
  });
}

/** How many times the pitch changes direction. */
function turns(steps: Range[]): number {
  let count = 0;
  for (let i = 2; i < steps.length; i++) {
    if ((steps[i].mean - steps[i - 1].mean) * (steps[i - 1].mean - steps[i - 2].mean) < 0) count++;
  }
  return count;
}

export const steady = (value: number): Range => ({ min: value, max: value, mean: value });

/** Frequency in Hz with `fm` (Hz) and `detune` (cents) on top of `base`, as Web Audio adds them up. */
export function modulated(base: number, fm: Range, detune: Range): Range {
  const at = (key: keyof Range) => (base + fm[key]) * 2 ** (detune[key] / 1200);
  return { min: at('min'), max: at('max'), mean: at('mean') };
}
