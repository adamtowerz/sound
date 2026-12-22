/**
 * A stereo reverb, kept free of Web Audio so it can run in an AudioWorklet and
 * be unit tested. It's a feedback delay network: the input is smeared by a few
 * allpass filters, then circulates through eight delay lines that feed into
 * each other, losing a little level (decay) and treble (damping) on each pass.
 * The lines drift slightly in length, so long tails shimmer rather than ring.
 */

export interface ReverbParams {
  /** Scales the delay lines: the room's dimensions, 1 being a hall. */
  size: number;
  /** Seconds for the tail to fall by 60 dB (before damping). */
  decay: number;
  /** Hz: treble above this dies away faster. */
  damping: number;
  /** 0 is only the dry signal, 1 only the reverb. */
  mix: number;
}

/** Delay lines at size 1, in seconds; unrelated lengths, so echoes don't line up. */
const LINES = [0.0311, 0.0373, 0.0419, 0.0473, 0.0539, 0.0611, 0.0677, 0.0733];
const MEAN_LINE = LINES.reduce((a, b) => a + b) / LINES.length;
export const MAX_SIZE = 3;
/** Input smearing, in seconds, for the left channel; the right's are slightly longer. */
const DIFFUSERS = [0.0036, 0.0048, 0.0093, 0.0127];
const DIFFUSION = 0.65;
/** How far the lines drift, in seconds, and how fast, in Hz. */
const DRIFT = 0.00015;
const DRIFT_RATES = [0.31, 0.37, 0.43, 0.53, 0.59, 0.67, 0.73, 0.83];
/** Below this the tail is silence; stops it decaying into slow denormal numbers. */
const SILENCE = 1e-12;

const smoothing = (cutoff: number, sampleRate: number) => 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);

/** Seconds for the tail to fall by 60 dB at a frequency, damping included. */
export function decayAt(frequency: number, { size, decay, damping }: Omit<ReverbParams, 'mix'>, sampleRate = 48000): number {
  const a = smoothing(damping, sampleRate);
  const w = (2 * Math.PI * frequency) / sampleRate;
  const b = 1 - a;
  const dampingDb = -20 * Math.log10(a / Math.sqrt(1 - 2 * b * Math.cos(w) + b * b));
  const pass = MEAN_LINE * size;
  return (60 * pass) / ((60 * pass) / decay + dampingDb);
}

class Allpass {
  private buffer: Float32Array;
  private at = 0;
  constructor(length: number) {
    this.buffer = new Float32Array(Math.max(1, Math.round(length)));
  }
  process(x: number): number {
    const delayed = this.buffer[this.at];
    const v = x - DIFFUSION * delayed;
    this.buffer[this.at] = Math.abs(v) < SILENCE ? 0 : v;
    if (++this.at === this.buffer.length) this.at = 0;
    return delayed + DIFFUSION * v;
  }
}

export class ReverbCore {
  private lines: Float32Array[];
  private mask: number;
  private write = 0;
  private lowpass = new Float64Array(LINES.length);
  private read = new Float64Array(LINES.length);
  /** Each line's length in samples at the end of the last block, and its change per sample in this one. */
  private lengths = new Float64Array(LINES.length);
  private steps = new Float64Array(LINES.length);
  private gains = new Float64Array(LINES.length);
  private diffusers: Allpass[][];
  private time = 0;
  private size = 0;
  private mix = 0;

  constructor(private sampleRate: number) {
    let capacity = 1;
    while (capacity < (LINES[LINES.length - 1] * MAX_SIZE + DRIFT) * sampleRate + 8) capacity *= 2;
    this.mask = capacity - 1;
    this.lines = LINES.map(() => new Float32Array(capacity));
    this.diffusers = [1, 1.07].map((spread) => DIFFUSERS.map((s) => new Allpass(s * spread * sampleRate)));
  }

  private length(i: number): number {
    return (LINES[i] * this.size + DRIFT * (1 + Math.sin(2 * Math.PI * DRIFT_RATES[i] * this.time + i))) * this.sampleRate;
  }

  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, p: ReverbParams) {
    const n = outL.length;
    const { lines, mask, read, lowpass, lengths, steps, gains } = this;
    const count = lines.length;

    if (this.size === 0) {
      this.size = p.size;
      this.mix = p.mix;
      for (let i = 0; i < count; i++) lengths[i] = this.length(i);
    }
    // The room changes size over ~0.1 s, bending the tail's pitch rather than clicking.
    this.size += (p.size - this.size) * (1 - Math.exp(-n / (0.1 * this.sampleRate)));
    this.time += n / this.sampleRate;
    for (let i = 0; i < count; i++) {
      steps[i] = (this.length(i) - lengths[i]) / n;
      gains[i] = 10 ** ((-3 * LINES[i] * this.size) / p.decay);
    }
    const a = smoothing(p.damping, this.sampleRate);
    // Longer tails pile up more sound, so less goes in: DECAY changes the length, not the loudness.
    const inject = Math.sqrt(1 - 10 ** ((-6 * MEAN_LINE * this.size) / p.decay)) / 2;
    const mixStep = (p.mix - this.mix) / n;

    for (let s = 0; s < n; s++) {
      let left = inL[s];
      let right = inR[s];
      for (const d of this.diffusers[0]) left = d.process(left);
      for (const d of this.diffusers[1]) right = d.process(right);

      let sum = 0;
      for (let i = 0; i < count; i++) {
        lengths[i] += steps[i];
        const at = this.write - lengths[i];
        const whole = Math.floor(at);
        const f = at - whole;
        const line = lines[i];
        // Cubic interpolation: linear would eat treble on every pass.
        const y0 = line[(whole - 1) & mask];
        const y1 = line[whole & mask];
        const y2 = line[(whole + 1) & mask];
        const y3 = line[(whole + 2) & mask];
        const x = y1 + 0.5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0)));
        lowpass[i] += a * (x - lowpass[i]);
        if (Math.abs(lowpass[i]) < SILENCE) lowpass[i] = 0;
        read[i] = lowpass[i] * gains[i];
        sum += read[i];
      }

      // Every line feeds every other, losing nothing in the exchange (a Householder matrix).
      const shared = (2 / count) * sum;
      for (let i = 0; i < count; i++) lines[i][this.write] = read[i] - shared + inject * (i % 2 ? right : left);
      this.write = (this.write + 1) & mask;

      // Each side hears its own four lines, which is where the width comes from.
      const wetL = read[0] - read[2] + read[4] - read[6];
      const wetR = read[1] - read[3] + read[5] - read[7];
      this.mix += mixStep;
      outL[s] = inL[s] * (1 - this.mix) + wetL * this.mix;
      outR[s] = inR[s] * (1 - this.mix) + wetR * this.mix;
    }
    this.mix = p.mix;
  }
}
