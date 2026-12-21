import { parsePattern, STEPS } from '../pattern';
import type { ModuleDefinition } from '../types';
import { num } from '../util';
import { DIVISIONS } from './sequencer';

/** One output, and one row of the grid, per lane. */
export const LANES = ['A', 'B', 'C', 'D'] as const;

/**
 * Decides what plays, in front of the sequencers: a clock router. It passes
 * the ticks arriving on CLK to one of its outputs, A–D, at a time. Each of its
 * 16 steps (a bar each, at the default ÷16) picks a lane, or holds the last
 * one. Patch each output into a different Sequencer's CLK and only the chosen
 * sequencer advances; the others wait where they are. A song is then a row of
 * choices, and each sequencer stays one pattern.
 */
export const arranger: ModuleDefinition = {
  type: 'arranger',
  label: 'Arranger',
  category: 'control',
  description: 'Routes clock ticks to one of its outputs (A–D) at a time, so only the sequencer patched there plays. Each step picks a lane for a bar.',
  inputs: [
    { id: 'clock', label: 'Clk', kind: 'trigger' },
    { id: 'reset', label: 'Reset', kind: 'trigger' },
  ],
  outputs: LANES.map((lane) => ({ id: lane.toLowerCase(), label: lane, kind: 'trigger' as const })),
  params: [
    // Same format as a sequencer pattern: at most one lane (row) per step.
    { id: 'sequence', type: 'data', default: '0,,1,,0,,1,1' },
    { id: 'div', label: 'Div', type: 'enum', options: DIVISIONS, default: '16' },
  ],
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let sequence = parsePattern(String(p.sequence));
    let ticks = 0;
    let lastTick: number | null = null;
    /** The lane ticks go to; none until a step chooses one. */
    let lane: number | undefined;
    /** Steps up to the last one with a choice; the song loops there. */
    const length = () => Math.max(1, ...sequence.map((s, i) => (s.length ? i + 1 : 0)));
    const played: { step: number; lane?: number; time: number }[] = [];
    const running = () => lastTick !== null && ctx.currentTime - lastTick < 1;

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
          lane = undefined;
          return;
        }
        if (port !== 'clock') return;
        lastTick = event.time;
        const div = num(p.div) || 1;
        const tick = ticks++;
        if (tick % div === 0) {
          const step = (tick / div) % Math.min(STEPS, length());
          const choice = sequence[step][0];
          if (choice !== undefined && choice < LANES.length) lane = choice;
          played.push({ step, lane, time: event.time });
          if (played.length > 8) played.shift();
        }
        if (lane !== undefined) emit(LANES[lane].toLowerCase(), event);
      },
      getStatus() {
        const now = ctx.currentTime;
        const current = running() ? played.findLast((s) => s.time <= now) : undefined;
        return { playing: running(), step: current?.step, values: current?.lane === undefined ? undefined : { lane: current.lane } };
      },
      dispose() {},
    };
  },
};
