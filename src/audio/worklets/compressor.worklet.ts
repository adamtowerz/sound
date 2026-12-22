/**
 * The Compressor's and Upward compressor's audio thread. Input 0 is the signal, input 1 the
 * sidechain, both stereo; output 0 is the compressed signal, output 1 the gain reduction
 * as a 0–1 control signal. The main thread says whether the sidechain is
 * patched (an input wired through a node always carries channels, even
 * silent ones), and gets the meter values back about sixty times a second.
 */
import { CompressorCore, toDb, type CompressorParams } from '../dsp/compressor';
import { peakOf, REPORT_EVERY } from './meter';

const PARAMS = ['threshold', 'ratio', 'attack', 'release'] as const;

class CompressorProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -24, minValue: -60, maxValue: 0, automationRate: 'a-rate' },
      { name: 'ratio', defaultValue: 4, minValue: 1, maxValue: 20, automationRate: 'a-rate' },
      { name: 'attack', defaultValue: 0.01, minValue: 0.0001, maxValue: 0.5, automationRate: 'a-rate' },
      { name: 'release', defaultValue: 0.15, minValue: 0.005, maxValue: 2, automationRate: 'a-rate' },
    ];
  }

  private core: CompressorCore;
  private sidePatched = false;
  private running = true;
  private sinceReport = 0;
  /** Peaks since the last report: single samples would jump about with the waveform. */
  private peaks = { input: 0, output: 0, side: 0, reduction: 0 };

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    this.core = new CompressorCore(sampleRate, options?.processorOptions?.upward);
    this.port.onmessage = (e: MessageEvent<{ sidePatched?: boolean; stop?: boolean }>) => {
      if (e.data.sidePatched !== undefined) this.sidePatched = e.data.sidePatched;
      if (e.data.stop) this.running = false;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
    const out = outputs[0];
    const input = inputs[0];
    const side = this.sidePatched ? (inputs[1] ?? []) : undefined;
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
    peaks.input = peakOf(input, peaks.input);
    peaks.output = peakOf(out, peaks.output);
    if (side) peaks.side = peakOf(side, peaks.side);
    // The furthest it's gone from leaving the signal alone, either way.
    if (Math.abs(this.core.reduction) > Math.abs(peaks.reduction)) peaks.reduction = this.core.reduction;

    this.sinceReport += out[0].length;
    if (this.sinceReport >= REPORT_EVERY) {
      this.sinceReport = 0;
      const { threshold, ratio } = params(out[0].length - 1);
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
