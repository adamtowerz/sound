/**
 * A look-ahead peak limiter, kept free of Web Audio so it can run in an
 * AudioWorklet and be unit tested. The signal is delayed by the look-ahead, so
 * the gain can come down smoothly before a peak arrives instead of clipping it.
 */

/** Longest look-ahead, in seconds. */
export const MAX_LOOKAHEAD = 0.02;

export interface LimiterParams {
  /** dB. Nothing comes out above it. */
  ceiling: number;
  /** Seconds to come back up (~63%). */
  release: number;
  /** Seconds; also how far the output lags the input. */
  lookahead: number;
}

export class LimiterCore {
  /** Current gain reduction, dB (≥ 0). */
  reduction = 0;

  private size: number;
  private delays: Float32Array[];
  /** Gain wanted at each sample, after holding and release. */
  private wanted: Float32Array;
  private released = 1;
  /** Samples seen so far. */
  private time = 0;
  // The lowest gain within the look-ahead, as a queue of rising values: the
  // front is the minimum, and each entry leaves once it's too old.
  private queueGain: Float32Array;
  private queueTime: Float64Array;
  private front = 0;
  private back = 0;

  constructor(private sampleRate: number, channels = 2) {
    this.size = Math.ceil(MAX_LOOKAHEAD * sampleRate) + 2;
    this.delays = Array.from({ length: channels }, () => new Float32Array(this.size));
    this.wanted = new Float32Array(this.size).fill(1);
    this.queueGain = new Float32Array(this.size);
    this.queueTime = new Float64Array(this.size);
  }

  /** Channels are turned down together, so the stereo image holds still. `gr` receives how far, 0–1. */
  process(inputs: Float32Array[], outputs: Float32Array[], { ceiling, release, lookahead }: LimiterParams, gr?: Float32Array) {
    const { size, delays, wanted, queueGain, queueTime } = this;
    const limit = 10 ** (ceiling / 20);
    const ahead = Math.round(Math.min(MAX_LOOKAHEAD, Math.max(0, lookahead)) * this.sampleRate);
    const rise = 1 - Math.exp(-1 / (Math.max(1e-4, release) * this.sampleRate));
    const at = (t: number) => ((t % size) + size) % size;
    // Summed afresh each block, so rounding errors can't build up.
    let sum = 0;
    for (let k = 1; k <= ahead + 1; k++) sum += wanted[at(this.time - k)];

    for (let i = 0; i < outputs[0].length; i++) {
      const t = this.time++;
      const now = t % size;
      let peak = 0;
      for (let c = 0; c < delays.length; c++) {
        const x = inputs[c]?.[i] ?? 0;
        delays[c][now] = x;
        peak = Math.max(peak, Math.abs(x));
      }
      const gain = peak > limit ? limit / peak : 1;
      while (this.back > this.front && queueGain[(this.back - 1) % size] >= gain) this.back--;
      queueGain[this.back % size] = gain;
      queueTime[this.back % size] = t;
      this.back++;
      while (queueTime[this.front % size] < t - ahead) this.front++;

      // Down at once, back up over the release. Averaging over the look-ahead
      // then turns each step down into a ramp that lands as the peak comes out.
      const held = queueGain[this.front % size];
      this.released = held < this.released ? held : this.released + (held - this.released) * rise;
      sum += this.released - wanted[at(t - ahead - 1)];
      wanted[now] = this.released;
      const g = Math.min(1, sum / (ahead + 1));

      const then = at(t - ahead);
      // The clamp only matters while the ceiling or look-ahead is itself being moved.
      for (let c = 0; c < outputs.length; c++) outputs[c][i] = Math.min(limit, Math.max(-limit, delays[c][then] * g));
      if (gr) gr[i] = 1 - g;
      this.reduction = -20 * Math.log10(Math.max(1e-6, g));
    }
  }
}
