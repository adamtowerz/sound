import type { ModuleDefinition } from '../types';
import { glide, num } from '../util';

export const REVERB_PROCESSOR = 'reverb';
const PARAMS = ['size', 'decay', 'damping', 'mix'] as const;

/**
 * Puts the sound in a space. SIZE is how big (small rings like a pipe, large
 * blooms slowly), DECAY how long it lingers, DAMP how soon the treble goes.
 * Its output is stereo, wider than what went in.
 *
 * Runs on the audio thread (worklets/reverb.worklet.ts, DSP in dsp/reverb.ts):
 * Web Audio's own reverb plays back a fixed recording, so its size and decay
 * couldn't be turned or patched while it sounds.
 */
export const reverb: ModuleDefinition = {
  type: 'reverb',
  label: 'Reverb',
  category: 'processor',
  description: 'Puts the sound in a space, in stereo. Size: how big. Decay: seconds to fade by 60 dB. Damp: treble above this fades sooner.',
  inputs: [{ id: 'in', label: 'In', kind: 'audio' }],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [
    { id: 'size', label: 'Size', type: 'number', min: 0.1, max: 3, default: 1, scale: 'log' },
    { id: 'decay', label: 'Decay', type: 'number', min: 0.1, max: 60, default: 3, scale: 'log', unit: 's' },
    { id: 'damping', label: 'Damp', type: 'number', min: 200, max: 20000, default: 6000, scale: 'log', unit: 'Hz' },
    { id: 'mix', label: 'Mix', type: 'number', min: 0, max: 1, default: 0.3 },
  ],
  bypass: { out: 'in' },
  create({ ctx }, p) {
    const node = new AudioWorkletNode(ctx, REVERB_PROCESSOR, {
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
    });
    const audioParams = Object.fromEntries(PARAMS.map((id) => [id, node.parameters.get(id)!]));
    for (const id of PARAMS) audioParams[id].value = num(p[id]);
    return {
      inputs: { in: node },
      outputs: { out: node },
      audioParams,
      setParam(id, value) {
        if (id in audioParams) glide(audioParams[id], num(value), ctx);
      },
      dispose() {
        node.port.postMessage('stop');
        node.disconnect();
      },
    };
  },
};
