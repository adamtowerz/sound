import { parsePattern, SLOTS, STEPS } from '../pattern';
import type { ModuleDefinition } from '../types';
import { num } from '../util';
import { DIVISIONS } from './sequencer';

/**
 * A sequencer of sequences: 16 steps (a bar each, at the default ÷16), each
 * choosing a pattern slot (A–D) or holding the current one. It sends the
 * choice as a note (C = A, C♯ = B, …) on PATTERN, so patching PATTERN into a
 * Sequencer's PATTERN input turns its steps into a song. Nothing about it is
 * special: it's a clocked step sequencer whose notes happen to pick patterns.
 */
export const arranger: ModuleDefinition = {
  type: 'arranger',
  label: 'Arranger',
  category: 'control',
  description: 'Orders patterns into a song: each step picks the pattern (A–D) Sequencers patched to it play next.',
  inputs: [
    { id: 'clock', label: 'Clk', kind: 'trigger' },
    { id: 'reset', label: 'Reset', kind: 'trigger' },
  ],
  outputs: [{ id: 'pattern', label: 'Pattern', kind: 'note' }],
  params: [
    // Same format as a sequencer pattern, one row (slot) per step at most.
    { id: 'sequence', type: 'data', default: '0,,1,,0,,1,1' },
    { id: 'div', label: 'Div', type: 'enum', options: DIVISIONS, default: '16' },
  ],
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let sequence = parsePattern(String(p.sequence));
    let ticks = 0;
    let lastTick: number | null = null;
    /** Steps with a choice loop round at the last one; later empty steps are skipped. */
    const length = () => Math.max(1, ...sequence.map((s, i) => (s.length ? i + 1 : 0)));
    const played: { step: number; time: number }[] = [];
    const running = () => lastTick !== null && ctx.currentTime - lastTick < 2;

    return {
      inputs: {},
      outputs: {},
      setParam(id, value) {
        p[id] = value;
        if (id === 'sequence') sequence = parsePattern(String(value));
      },
      onEvent(port, event) {
        if (event.type !== 'trigger') return;
        if (port === 'reset') {
          ticks = 0;
          return;
        }
        if (port !== 'clock') return;
        lastTick = event.time;
        const div = num(p.div) || 1;
        const tick = ticks++;
        if (tick % div !== 0) return;
        const step = (tick / div) % Math.min(STEPS, length());
        played.push({ step, time: event.time });
        if (played.length > 8) played.shift();
        const slot = sequence[step][0];
        if (slot === undefined || slot >= SLOTS) return;
        const note = 60 + slot;
        emit('pattern', { type: 'noteOn', note, velocity: 1, time: event.time });
        emit('pattern', { type: 'noteOff', note, time: event.time + 0.01 });
      },
      getStatus() {
        const now = ctx.currentTime;
        const current = running() ? played.findLast((s) => s.time <= now) : undefined;
        return { playing: running(), step: current?.step };
      },
      dispose() {},
    };
  },
};
