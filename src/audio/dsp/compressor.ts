/**
 * A feed-forward compressor, kept free of Web Audio so it can run in an
 * AudioWorklet and be unit tested. Level detection is per-sample peak, in dB;
 * the gain computer has a soft knee; gain reduction is smoothed with separate
 * attack and release times.
 */

/** Width of the soft knee around the threshold, in dB. */
export const KNEE_DB = 6;

export interface CompressorParams {
  /** dB */
  threshold: number;
  /** n:1 */
  ratio: number;
  /** Seconds to apply reduction (~63%). */
  attack: number;
  /** Seconds to let it go (~63%). */
  release: number;
}

export const toDb = (x: number) => 20 * Math.log10(Math.abs(x) + 1e-9);

/** The static curve: output level for an input level, both in dB. */
export function outputLevel(inputDb: number, threshold: number, ratio: number, knee = KNEE_DB): number {
  const over = inputDb - threshold;
  if (2 * over < -knee) return inputDb;
  if (2 * Math.abs(over) <= knee) return inputDb + ((1 / ratio - 1) * (over + knee / 2) ** 2) / (2 * knee);
  return threshold + over / ratio;
}

/** The most a quiet signal is turned up, in dB. */
export const MAX_LIFT = 24;
/**
 * Between these levels (dB) the lift fades out again. Silence is left alone:
 * otherwise it would bring up noise, and the first note after a gap would
 * arrive with the gain still turned all the way up.
 */
const LIFT_FADE = { from: -60, to: -80 };

/** The other way round: below the threshold, every `ratio` dB further down comes out as 1 dB. */
export function liftedLevel(inputDb: number, threshold: number, ratio: number): number {
  const lift = 2 * threshold - outputLevel(2 * threshold - inputDb, threshold, ratio) - inputDb;
  const fade = Math.min(1, Math.max(0, (inputDb - LIFT_FADE.to) / (LIFT_FADE.from - LIFT_FADE.to)));
  return inputDb + Math.min(MAX_LIFT, lift) * fade;
}

/** How fast the upward detector lets go of a peak, seconds: long enough to see past the dips within a low note's wave. */
const PEAK_FALL = 0.02;

export class CompressorCore {
  /** Current gain reduction, dB. Negative when turning up. */
  reduction = 0;
  private peak = 0;
  private fall: number;

  /** `upward`: turn quiet signals up, instead of loud ones down. */
  constructor(
    private sampleRate: number,
    private upward = false,
  ) {
    this.fall = Math.exp(-1 / (PEAK_FALL * sampleRate));
  }

  /**
   * Compresses `inputs` into `outputs`, one array per channel. The detector
   * listens to `side` when given, else to the input: whichever channel is
   * loudest, turning them all down together so the stereo image holds still.
   * `gr` (optional) receives how much the gain is
   * turned down, 0 (none) to 1 (silenced), or how far up, 0 to 1 (MAX_LIFT). Params may change per sample.
   */
  process(
    inputs: Float32Array[],
    outputs: Float32Array[],
    params: (i: number) => CompressorParams,
    side?: Float32Array[],
    gr?: Float32Array,
  ) {
    const sr = this.sampleRate;
    const heard = side ?? inputs;
    for (let i = 0; i < outputs[0].length; i++) {
      const p = params(i);
      let peak = 0;
      for (let c = 0; c < heard.length; c++) peak = Math.max(peak, Math.abs(heard[c][i]));
      if (this.upward) peak = this.peak = Math.max(peak, this.peak * this.fall);
      const level = toDb(peak);
      const ratio = Math.max(1, p.ratio);
      const target = level - (this.upward ? liftedLevel(level, p.threshold, ratio) : outputLevel(level, p.threshold, ratio));
      // Attack is how fast it answers to getting louder, release to getting quieter, whichever way it turns.
      const time = target > this.reduction ? p.attack : p.release;
      const coef = Math.exp(-1 / (Math.max(1e-5, time) * sr));
      this.reduction = coef * this.reduction + (1 - coef) * target;
      const gain = 10 ** (-this.reduction / 20);
      for (let c = 0; c < outputs.length; c++) outputs[c][i] = (inputs[c]?.[i] ?? 0) * gain;
      if (gr) gr[i] = this.upward ? -this.reduction / MAX_LIFT : 1 - gain;
    }
  }
}
