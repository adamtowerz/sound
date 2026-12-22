import type { ModuleDefinition } from '../types';
import { glide, num } from '../util';

/** Butterworth filters: two in a row make a Linkwitz-Riley crossover (24 dB per octave). */
const BUTTERWORTH = Math.SQRT1_2;
const BUTTERWORTH_DB = 20 * Math.log10(BUTTERWORTH);

/**
 * Splits a signal into three bands at two frequencies, to treat each on its
 * own: a Compressor on each makes a multiband compressor. Untouched, the bands
 * add back up to the same tone (only the phase turns), so patching them all
 * into one socket undoes the split.
 */
export const crossover: ModuleDefinition = {
  type: 'crossover',
  label: 'Crossover',
  category: 'processor',
  description: 'Splits a signal into low, mid and high bands. Treat each on its own (a Compressor on each is multiband compression), then patch them into one input to put them back together.',
  inputs: [{ id: 'in', label: 'In', kind: 'audio' }],
  outputs: [
    { id: 'low', label: 'Low', kind: 'audio' },
    { id: 'mid', label: 'Mid', kind: 'audio' },
    { id: 'high', label: 'High', kind: 'audio' },
  ],
  params: [
    { id: 'lowSplit', label: 'Low / mid', type: 'number', min: 20, max: 20000, default: 200, scale: 'log', unit: 'Hz' },
    { id: 'highSplit', label: 'Mid / high', type: 'number', min: 20, max: 20000, default: 2500, scale: 'log', unit: 'Hz' },
  ],
  // The whole signal on one band: on all three, putting them back together would triple it.
  bypass: { mid: 'in' },
  create({ ctx }, p) {
    const input = new GainNode(ctx);
    const nodes: AudioNode[] = [input];
    // Each frequency is a signal of its own, moving all the filters that share it together.
    const split = (id: string) => {
      const source = new ConstantSourceNode(ctx, { offset: num(p[id]) });
      source.start();
      nodes.push(source);
      return source;
    };
    const lowSplit = split('lowSplit');
    const highSplit = split('highSplit');
    const pass = (from: AudioNode, type: BiquadFilterType, at: ConstantSourceNode): AudioNode => {
      const filter = new BiquadFilterNode(ctx, { type, frequency: 0, Q: type === 'allpass' ? BUTTERWORTH : BUTTERWORTH_DB });
      at.connect(filter.frequency);
      from.connect(filter);
      nodes.push(filter);
      return filter;
    };
    const twice = (from: AudioNode, type: BiquadFilterType, at: ConstantSourceNode) => pass(pass(from, type, at), type, at);

    const upper = twice(input, 'highpass', lowSplit);
    // The low band never meets the second split, so it's given the same turn
    // of phase; otherwise the bands would partly cancel when added together.
    const low = pass(twice(input, 'lowpass', lowSplit), 'allpass', highSplit);
    const mid = twice(upper, 'lowpass', highSplit);
    const high = twice(upper, 'highpass', highSplit);

    return {
      inputs: { in: input },
      outputs: { low, mid, high },
      // No one band stands for the whole.
      monitor: input,
      audioParams: { lowSplit: lowSplit.offset, highSplit: highSplit.offset },
      setParam(id, value) {
        if (id === 'lowSplit') glide(lowSplit.offset, num(value), ctx);
        else if (id === 'highSplit') glide(highSplit.offset, num(value), ctx);
      },
      dispose() {
        lowSplit.stop();
        highSplit.stop();
        for (const node of nodes) node.disconnect();
      },
    };
  },
};
