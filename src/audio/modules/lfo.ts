import type { ModuleDefinition } from '../types';
import { glide, num } from '../util';
import { WAVEFORMS } from './oscillator';

export const lfo: ModuleDefinition = {
  type: 'lfo',
  label: 'LFO',
  category: 'modulator',
  description: 'Low-frequency oscillator for modulation. Outputs ±depth.',
  inputs: [],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [
    { id: 'waveform', label: 'Wave', type: 'enum', options: WAVEFORMS, default: 'sine' },
    { id: 'rate', label: 'Rate', type: 'number', min: 0.01, max: 50, default: 2, scale: 'log', unit: 'Hz' },
    { id: 'depth', label: 'Depth', type: 'number', min: 0, max: 1, default: 1 },
  ],
  create({ ctx }, p) {
    const osc = new OscillatorNode(ctx, { type: p.waveform as OscillatorType, frequency: num(p.rate) });
    const out = new GainNode(ctx, { gain: num(p.depth) });
    osc.connect(out);
    osc.start();

    return {
      inputs: {},
      audioParams: { rate: osc.frequency, depth: out.gain },
      outputs: { out },
      setParam(id, value) {
        switch (id) {
          case 'waveform': osc.type = value as OscillatorType; break;
          case 'rate': glide(osc.frequency, num(value), ctx); break;
          case 'depth': glide(out.gain, num(value), ctx); break;
        }
      },
      dispose() {
        osc.stop();
        osc.disconnect();
        out.disconnect();
      },
    };
  },
};
