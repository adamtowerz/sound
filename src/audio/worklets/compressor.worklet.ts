/**
 * The Compressor module's audio thread. Input 0 is the signal, input 1 the
 * sidechain; output 0 is the compressed signal, output 1 the gain reduction
 * as a 0–1 control signal. The main thread says whether the sidechain is
 * patched (an input wired through a node always carries channels, even
 * silent ones), and gets the meter values back about sixty times a second.
 */
import { CompressorCore, toDb, type CompressorParams } from '../dsp/compressor';

const PARAMS = ['threshold', 'ratio', 'attack', 'release'] as const;
/** Samples between meter reports (~60 per second at 48 kHz, one per drawn frame). */
const REPORT_EVERY = 768;

const peak = (block: Float32Array, from: number) => {
  let max = from;
  for (let i = 0; i < block.length; i++) max = Math.max(max, Math.abs(block[i]));
  return max;
};

class CompressorProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -24, minValue: -60, maxValue: 0, automationRate: 'a-rate' },
      { name: 'ratio', defaultValue: 4, minValue: 1, maxValue: 20, automationRate: 'a-rate' },
      { name: 'attack', defaultValue: 0.01, minValue: 0.0001, maxValue: 0.5, automationRate: 'a-rate' },
      { name: 'release', defaultValue: 0.15, minValue: 0.005, maxValue: 2, automationRate: 'a-rate' },
    ];
  }

  private core = new CompressorCore(sampleRate);
  private sidePatched = false;
  private running = true;
  private sinceReport = 0;
  /** Peaks since the last report: single samples would jump about with the waveform. */
  private peaks = { input: 0, output: 0, side: 0, reduction: 0 };
  private silence = new Float32Array(128);

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    this.port.onmessage = (e: MessageEvent<{ sidePatched?: boolean; stop?: boolean }>) => {
      if (e.data.sidePatched !== undefined) this.sidePatched = e.data.sidePatched;
      if (e.data.stop) this.running = false;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
    const out = outputs[0][0];
    if (!out) return this.running;
    const input = inputs[0][0] ?? this.silence;
    const side = this.sidePatched ? (inputs[1]?.[0] ?? this.silence) : undefined;
    const values = {} as CompressorParams;
    const params = (i: number) => {
      for (const name of PARAMS) {
        const v = parameters[name];
        values[name] = v.length > 1 ? v[i] : v[0];
      }
      return values;
    };
    this.core.process(input, out, params, side, outputs[1]?.[0]);

    const peaks = this.peaks;
    peaks.input = peak(input, peaks.input);
    peaks.output = peak(out, peaks.output);
    if (side) peaks.side = peak(side, peaks.side);
    peaks.reduction = Math.max(peaks.reduction, this.core.reduction);

    this.sinceReport += out.length;
    if (this.sinceReport >= REPORT_EVERY) {
      this.sinceReport = 0;
      const { threshold, ratio } = params(out.length - 1);
      this.port.postMessage({
        input: toDb(peaks.input),
        output: toDb(peaks.output),
        level: toDb(side ? peaks.side : peaks.input),
        reduction: peaks.reduction,
        threshold,
        ratio,
        sidechained: side ? 1 : 0,
      });
      this.peaks = { input: 0, output: 0, side: 0, reduction: 0 };
    }
    return this.running;
  }
}

registerProcessor('compressor', CompressorProcessor);
