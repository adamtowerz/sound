import type { ModuleDefinition } from '../types';
import { glide, num } from '../util';

export const NOISE_PROCESSOR = 'noise';

export const noise: ModuleDefinition = {
  type: 'noise',
  label: 'Noise',
  category: 'source',
  description: 'White, pink or brown noise, generated on the audio thread by an AudioWorklet.',
  inputs: [],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [
    { id: 'color', label: 'Color', type: 'enum', options: ['white', 'pink', 'brown'], default: 'white' },
    { id: 'level', label: 'Level', type: 'number', min: 0, max: 1, default: 0.3 },
  ],
  create({ ctx }, p) {
    const gen = new AudioWorkletNode(ctx, NOISE_PROCESSOR, {
      numberOfInputs: 0,
      outputChannelCount: [1],
      processorOptions: { color: p.color },
    });
    const out = new GainNode(ctx, { gain: num(p.level) });
    gen.connect(out);

    return {
      inputs: {},
      audioParams: { level: out.gain },
      outputs: { out },
      setParam(id, value) {
        if (id === 'color') gen.port.postMessage({ color: value });
        if (id === 'level') glide(out.gain, num(value), ctx);
      },
      dispose() {
        gen.port.postMessage({ stop: true });
        gen.disconnect();
        out.disconnect();
      },
    };
  },
};
