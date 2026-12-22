import type { ModuleDefinition } from '../types';
import { glide, num } from '../util';

export const filter: ModuleDefinition = {
  type: 'filter',
  label: 'Filter',
  category: 'processor',
  description: 'Resonant filter. The cutoff input adds ±mod depth Hz to the cutoff.',
  inputs: [
    { id: 'in', label: 'In', kind: 'audio' },
    { id: 'cutoff', label: 'Cutoff', kind: 'audio', modulation: true, param: 'cutoff', depthParam: 'modDepth' },
  ],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [
    { id: 'mode', label: 'Mode', type: 'enum', options: ['lowpass', 'highpass', 'bandpass', 'notch'], default: 'lowpass' },
    { id: 'cutoff', label: 'Cutoff', type: 'number', min: 20, max: 20000, default: 1200, scale: 'log', unit: 'Hz' },
    { id: 'resonance', label: 'Res', type: 'number', min: 0.1, max: 30, default: 1, scale: 'log' },
    { id: 'modDepth', label: 'Mod depth', type: 'number', min: 0, max: 10000, default: 1000, unit: 'Hz' },
  ],
  create({ ctx }, p) {
    const biquad = new BiquadFilterNode(ctx, {
      type: p.mode as BiquadFilterType,
      frequency: num(p.cutoff),
      Q: num(p.resonance),
    });
    const mod = new GainNode(ctx, { gain: num(p.modDepth) });
    mod.connect(biquad.frequency);

    return {
      inputs: { in: biquad, cutoff: mod },
      audioParams: { resonance: biquad.Q },
      outputs: { out: biquad },
      setParam(id, value) {
        switch (id) {
          case 'mode': biquad.type = value as BiquadFilterType; break;
          case 'cutoff': glide(biquad.frequency, num(value), ctx); break;
          case 'resonance': glide(biquad.Q, num(value), ctx); break;
          case 'modDepth': glide(mod.gain, num(value), ctx); break;
        }
      },
      getResponse(frequencies, magnitude) {
        biquad.getFrequencyResponse(frequencies, magnitude, new Float32Array(frequencies.length));
      },
      dispose() {
        biquad.disconnect();
        mod.disconnect();
      },
    };
  },
};
