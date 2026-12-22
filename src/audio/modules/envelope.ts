import type { ModuleDefinition } from '../types';
import { holdAt, num } from '../util';

export const envelope: ModuleDefinition = {
  type: 'envelope',
  label: 'Envelope',
  category: 'modulator',
  description: 'ADSR envelope (0–1) opened and closed by notes on its gate input.',
  inputs: [{ id: 'gate', label: 'Gate', kind: 'note' }],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [
    { id: 'attack', label: 'Attack', type: 'number', min: 0.001, max: 5, default: 0.01, scale: 'log', unit: 's' },
    { id: 'decay', label: 'Decay', type: 'number', min: 0.001, max: 5, default: 0.2, scale: 'log', unit: 's' },
    { id: 'sustain', label: 'Sustain', type: 'number', min: 0, max: 1, default: 0.6 },
    { id: 'release', label: 'Release', type: 'number', min: 0.001, max: 10, default: 0.4, scale: 'log', unit: 's' },
  ],
  create({ ctx }, initial) {
    const p = { ...initial };
    const src = new ConstantSourceNode(ctx, { offset: 0 });
    src.start();
    const level = src.offset;
    // Notes currently held, so overlapping (legato) notes don't close the gate early.
    const held = new Set<number>();

    return {
      inputs: {},
      outputs: { out: src },
      setParam(id, value) {
        p[id] = value;
      },
      onEvent(port, event) {
        if (port !== 'gate' || (event.type !== 'noteOn' && event.type !== 'noteOff')) return;
        const t = event.time;
        if (event.type === 'noteOn') {
          held.add(event.note);
          const attack = num(p.attack);
          const peak = event.velocity;
          holdAt(level, t);
          level.linearRampToValueAtTime(peak, t + attack);
          // setTargetAtTime reaches ~95% of the target after 3 time constants.
          level.setTargetAtTime(num(p.sustain) * peak, t + attack, num(p.decay) / 3);
        } else {
          held.delete(event.note);
          if (held.size > 0) return;
          holdAt(level, t);
          level.setTargetAtTime(0, t, num(p.release) / 3);
        }
      },
      dispose() {
        src.stop();
        src.disconnect();
      },
    };
  },
};
