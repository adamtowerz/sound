/**
 * The Compressor module's audio thread. Input 0 is the signal, input 1 the
 * sidechain; output 0 is the compressed signal, output 1 the gain reduction
 * as a 0–1 control signal. The main thread says whether the sidechain is
 * patched (an input wired through a node always carries channels, even
 * silent ones), and gets the meter values back a few dozen times a second.
 */
import { CompressorCore, type CompressorParams } from '../dsp/compressor';

const PARAMS = ['threshold', 'ratio', 'attack', 'release'] as const;
/** Samples between meter reports (~30 per second at 48 kHz). */
const REPORT_EVERY = 1600;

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

    this.sinceReport += out.length;
    if (this.sinceReport >= REPORT_EVERY) {
      this.sinceReport = 0;
      this.port.postMessage({ reduction: this.core.reduction, level: this.core.level });
    }
    return this.running;
  }
}

registerProcessor('compressor', CompressorProcessor);
