/** The Reverb module's audio thread: stereo in, stereo out (see dsp/reverb.ts). */
import { ReverbCore } from '../dsp/reverb';

class ReverbProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'size', defaultValue: 1, minValue: 0.1, maxValue: 3, automationRate: 'k-rate' },
      { name: 'decay', defaultValue: 3, minValue: 0.1, maxValue: 60, automationRate: 'k-rate' },
      { name: 'damping', defaultValue: 6000, minValue: 200, maxValue: 20000, automationRate: 'k-rate' },
      { name: 'mix', defaultValue: 0.3, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  private core = new ReverbCore(sampleRate);
  private running = true;
  private silence = new Float32Array(128);

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    this.port.onmessage = () => (this.running = false);
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][], p: Record<string, Float32Array>): boolean {
    const [left, right] = outputs[0];
    const inL = inputs[0][0] ?? this.silence;
    const inR = inputs[0][1] ?? inL;
    this.core.process(inL, inR, left, right, { size: p.size[0], decay: p.decay[0], damping: p.damping[0], mix: p.mix[0] });
    return this.running;
  }
}

registerProcessor('reverb', ReverbProcessor);
