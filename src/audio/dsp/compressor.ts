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

export class CompressorCore {
  /** Current gain reduction, dB (≥ 0). */
  reduction = 0;

  constructor(private sampleRate: number) {}

  /**
   * Compresses `inputs` into `outputs`, one array per channel. The detector
   * listens to `side` when given, else to the input: whichever channel is
   * loudest, turning them all down together so the stereo image holds still.
   * `gr` (optional) receives how much the gain is
   * turned down, 0 (none) to 1 (silenced). Params may change per sample.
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
      const level = toDb(peak);
      const target = level - outputLevel(level, p.threshold, Math.max(1, p.ratio));
      const time = target > this.reduction ? p.attack : p.release;
      const coef = Math.exp(-1 / (Math.max(1e-5, time) * sr));
      this.reduction = coef * this.reduction + (1 - coef) * target;
      const gain = 10 ** (-this.reduction / 20);
      for (let c = 0; c < outputs.length; c++) outputs[c][i] = (inputs[c]?.[i] ?? 0) * gain;
      if (gr) gr[i] = 1 - gain;
    }
  }
}
