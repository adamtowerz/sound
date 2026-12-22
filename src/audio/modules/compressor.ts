import type { ModuleContext, ModuleDefinition, ModuleInstance, ParamValues } from '../types';
import { glide, num } from '../util';

export const COMPRESSOR_PROCESSOR = 'compressor';

/**
 * Turns loud signals down: above THRESHOLD, every RATIO dB in becomes 1 dB
 * out (with a soft knee), applied over ATTACK and let go over RELEASE. With a
 * signal in SIDE, it listens to that instead of IN: a kick in SIDE ducks a pad
 * in IN. GR puts out how far it's turning down, 0–1, to modulate anything
 * else with. Makeup gain is an Amp's job, after it.
 *
 * Runs on the audio thread (worklets/compressor.worklet.ts, DSP in
 * dsp/compressor.ts), since Web Audio's own compressor has no sidechain and
 * doesn't expose its gain reduction as a signal.
 */
export const compressor: ModuleDefinition = {
  type: 'compressor',
  label: 'Compressor',
  category: 'processor',
  description: 'Turns loud signals down above the threshold, by the ratio. SIDE: listen to another signal instead (ducking). GR: how far it’s turning down, as a 0–1 signal.',
  inputs: [
    { id: 'in', label: 'In', kind: 'audio' },
    { id: 'side', label: 'Side', kind: 'audio' },
  ],
  outputs: [
    { id: 'out', label: 'Out', kind: 'audio' },
    { id: 'gr', label: 'GR', kind: 'audio' },
  ],
  params: [
    { id: 'threshold', label: 'Threshold', type: 'number', min: -60, max: 0, default: -24, unit: 'dB' },
    { id: 'ratio', label: 'Ratio', type: 'number', min: 1, max: 20, default: 4, scale: 'log' },
    { id: 'attack', label: 'Attack', type: 'number', min: 0.0001, max: 0.5, default: 0.01, scale: 'log', unit: 's' },
    { id: 'release', label: 'Release', type: 'number', min: 0.005, max: 2, default: 0.15, scale: 'log', unit: 's' },
  ],
  bypass: { out: 'in' },
  create: (mc, p) => createCompressor(mc, p, 'gr'),
};

/** Either kind of compressor; `amount` is the output saying how far it's turning. */
export function createCompressor({ ctx }: ModuleContext, p: ParamValues, amount: 'gr' | 'lift'): ModuleInstance {
  const node = new AudioWorkletNode(ctx, COMPRESSOR_PROCESSOR, {
    numberOfInputs: 2,
    numberOfOutputs: 2,
    outputChannelCount: [2, 1],
    channelCount: 2,
    channelCountMode: 'explicit',
    processorOptions: { upward: amount === 'lift' },
  });
  const param = (id: string) => node.parameters.get(id)!;
  for (const id of ['threshold', 'ratio', 'attack', 'release']) param(id).value = num(p[id]);
  // Engine connections land on input 0, so the sidechain comes in through a gain into input 1.
  const side = new GainNode(ctx);
  side.connect(node, 0, 1);
  // Output 1 (gain reduction) needs a node of its own to be an output.
  const gr = new GainNode(ctx);
  node.connect(gr, 1, 0);

  /** Peak levels in dB, and the threshold and ratio in force (cables included), from the audio thread. */
  let meter: Record<string, number> | undefined;
  node.port.onmessage = (e: MessageEvent<Record<string, number>>) => (meter = e.data);

  return {
    inputs: { in: node, side },
    outputs: { out: node, [amount]: gr },
    audioParams: { threshold: param('threshold'), ratio: param('ratio'), attack: param('attack'), release: param('release') },
    setParam(id, value) {
      if (id === 'threshold' || id === 'ratio') glide(param(id), num(value), ctx);
      else if (id === 'attack' || id === 'release') param(id).setValueAtTime(num(value), ctx.currentTime);
    },
    setPatched(inputs) {
      node.port.postMessage({ sidePatched: inputs.has('side') });
    },
    getStatus() {
      return { values: meter };
    },
    dispose() {
      node.port.postMessage({ stop: true });
      node.disconnect();
      side.disconnect();
      gr.disconnect();
    },
  };
}
