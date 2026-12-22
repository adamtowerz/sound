import type { ModuleDefinition } from '../types';
import { glide, num } from '../util';

export const amp: ModuleDefinition = {
  type: 'amp',
  label: 'Amp',
  category: 'processor',
  description: 'Voltage-controlled amplifier: out = in × (level + cv × depth). Patch an envelope into cv with level at 0; turn its ring below the middle to duck instead.',
  inputs: [
    { id: 'in', label: 'In', kind: 'audio' },
    { id: 'cv', label: 'CV', kind: 'audio', modulation: true, param: 'level', depthParam: 'cvDepth' },
  ],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [
    { id: 'level', label: 'Level', type: 'number', min: 0, max: 2, default: 1 },
    { id: 'cvDepth', label: 'CV depth', type: 'number', min: -2, max: 2, default: 1 },
  ],
  bypass: { out: 'in' },
  create({ ctx }, p) {
    const vca = new GainNode(ctx, { gain: num(p.level) });
    // Inputs must be AudioNodes, so CV reaches the gain param through a
    // gain, which sets its depth. Signals connected to an AudioParam are summed with its value.
    const cv = new GainNode(ctx, { gain: num(p.cvDepth) });
    cv.connect(vca.gain);
    return {
      inputs: { in: vca, cv },
      outputs: { out: vca },
      setParam(id, value) {
        if (id === 'level') glide(vca.gain, num(value), ctx);
        if (id === 'cvDepth') glide(cv.gain, num(value), ctx);
      },
      dispose() {
        vca.disconnect();
        cv.disconnect();
      },
    };
  },
};

