import type { ModuleDefinition } from '../types';
import { compressor, createCompressor } from './compressor';

/**
 * The Compressor's opposite: turns quiet signals up. Below THRESHOLD, every
 * RATIO dB further down comes out as 1 dB (up to 24 dB louder; silence is left alone), so tails, room
 * and detail come forward while peaks stay as they are. Follow it with a
 * Compressor to squeeze from both sides.
 */
export const upward: ModuleDefinition = {
  type: 'upward',
  label: 'Upward compressor',
  category: 'processor',
  description: 'Turns quiet signals up below the threshold, by the ratio, bringing out tails and detail. SIDE: listen to another signal instead. LIFT: how far it’s turning up, as a 0–1 signal.',
  inputs: compressor.inputs,
  outputs: [
    { id: 'out', label: 'Out', kind: 'audio' },
    { id: 'lift', label: 'Lift', kind: 'audio' },
  ],
  params: compressor.params.map((p) => (p.id === 'threshold' && p.type === 'number' ? { ...p, default: -36 } : p)),
  bypass: compressor.bypass,
  create: (mc, p) => createCompressor(mc, p, 'lift'),
};
