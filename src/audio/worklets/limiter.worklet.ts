/**
 * The Limiter module's audio thread: stereo in, stereo out, and the gain
 * reduction as a 0–1 control signal on output 1 (see dsp/limiter.ts). The main
 * thread gets the meter values back about sixty times a second.
 */
import { toDb } from '../dsp/compressor';
import { LimiterCore, MAX_LOOKAHEAD } from '../dsp/limiter';
import { peakOf, REPORT_EVERY } from './meter';

class LimiterProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'ceiling', defaultValue: -1, minValue: -24, maxValue: 0, automationRate: 'k-rate' },
      { name: 'release', defaultValue: 0.1, minValue: 0.005, maxValue: 1, automationRate: 'k-rate' },
      { name: 'lookahead', defaultValue: 0.005, minValue: 0, maxValue: MAX_LOOKAHEAD, automationRate: 'k-rate' },
    ];
  }

  private core = new LimiterCore(sampleRate);
  private running = true;
  private sinceReport = 0;
  private peaks = { input: 0, output: 0, reduction: 0 };

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    this.port.onmessage = () => (this.running = false);
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][], p: Record<string, Float32Array>): boolean {
    const out = outputs[0];
    const ceiling = p.ceiling[0];
    this.core.process(inputs[0], out, { ceiling, release: p.release[0], lookahead: p.lookahead[0] }, outputs[1]?.[0]);

    const peaks = this.peaks;
    peaks.input = peakOf(inputs[0], peaks.input);
    peaks.output = peakOf(out, peaks.output);
    peaks.reduction = Math.max(peaks.reduction, this.core.reduction);
    this.sinceReport += out[0].length;
    if (this.sinceReport >= REPORT_EVERY) {
      this.sinceReport = 0;
      this.port.postMessage({ input: toDb(peaks.input), output: toDb(peaks.output), reduction: peaks.reduction, ceiling });
      this.peaks = { input: 0, output: 0, reduction: 0 };
    }
    return this.running;
  }
}

registerProcessor('limiter', LimiterProcessor);
