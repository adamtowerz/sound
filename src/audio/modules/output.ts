import type { ModuleDefinition } from '../types';
import { glide, num } from '../util';

export const output: ModuleDefinition = {
  type: 'output',
  label: 'Output',
  category: 'output',
  description: 'Whatever is wired here is what plays.',
  inputs: [{ id: 'in', label: 'In', kind: 'audio', param: 'volume' }],
  outputs: [],
  params: [{ id: 'volume', label: 'Volume', type: 'number', min: 0, max: 1, default: 0.8 }],
  create({ ctx, destination }, p) {
    const gain = new GainNode(ctx, { gain: num(p.volume) });
    gain.connect(destination);
    return {
      inputs: { in: gain },
      outputs: {},
      setParam(id, value) {
        if (id === 'volume') glide(gain.gain, num(value), ctx);
      },
      dispose() {
        gain.disconnect();
      },
    };
  },
};
