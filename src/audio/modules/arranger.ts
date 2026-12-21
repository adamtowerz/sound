import { parsePattern, STEPS } from '../pattern';
import type { ModuleDefinition } from '../types';
import { num } from '../util';
import { DIVISIONS } from './sequencer';

/** One output, and one row of the grid, per lane. */
export const LANES = ['A', 'B', 'C', 'D'] as const;

/**
 * Decides what plays, in front of the sequencers: a clock router. Each of its
 * steps (a bar each, at the default ÷16) is a set of lanes, A–D: one, several
 * at once (a chord of sequences), or none (silence). The clock ticks arriving
 * on CLK go to every output in the current step's set. Patch each output into
 * a different Sequencer's CLK and only the chosen sequencers advance; the
 * others wait where they are. LENGTH sets where the song loops.
 *
 * Resets travel with the ticks: a reset arriving on CLK (or RESET) starts the
 * song over and goes down every lane, so the sequencers behind it line up
 * too. ON SWITCH chooses what a sequencer does when its lane comes back in:
 * RESTART sends it a reset first (it plays from the top, like launching a
 * clip), RESUME doesn't (it carries on where it paused, like unmuting).
 */
export const arranger: ModuleDefinition = {
  type: 'arranger',
  label: 'Arranger',
  category: 'control',
  description:
    'Routes clock ticks to its outputs (A–D): each step picks any set of lanes for a bar, so the sequencers patched there play. Several lanes play together; none is silence.',
  inputs: [
    { id: 'clock', label: 'Clk', kind: 'trigger' },
    { id: 'reset', label: 'Reset', kind: 'trigger' },
  ],
  outputs: LANES.map((lane) => ({ id: lane.toLowerCase(), label: lane, kind: 'trigger' as const })),
  params: [
    // Same format as a sequencer pattern: each step holds any set of lanes (rows).
    { id: 'sequence', type: 'data', default: '0,0,1,1,0,0,1,0+1' },
    { id: 'length', label: 'Length', type: 'number', min: 1, max: STEPS, default: 8, integer: true },
    { id: 'div', label: 'Div', type: 'enum', options: DIVISIONS, default: '16' },
    { id: 'entry', label: 'On switch', type: 'enum', options: ['restart', 'resume'], default: 'restart' },
  ],
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let sequence = parsePattern(String(p.sequence));
    let ticks = 0;
    let lastTick: number | null = null;
    /** The lanes ticks go to now. */
    let lanes: number[] = [];
    const played: { step: number; lanes: number[]; time: number }[] = [];
    const running = () => lastTick !== null && ctx.currentTime - lastTick < 1;

    return {
      inputs: {},
      outputs: {},
      setParam(id, value) {
        p[id] = value;
        if (id === 'sequence') sequence = parsePattern(String(value));
      },
      onEvent(port, event) {
        if (event.type !== 'trigger' && event.type !== 'reset') return;
        if (port === 'reset' || (port === 'clock' && event.type === 'reset')) {
          // Start the song over, and pass the reset down every lane.
          ticks = 0;
          lanes = [];
          for (const lane of LANES) emit(lane.toLowerCase(), { type: 'reset', time: event.time });
          return;
        }
        if (port !== 'clock') return;
        lastTick = event.time;
        const div = num(p.div) || 1;
        const tick = ticks++;
        if (tick % div === 0) {
          const length = Math.min(STEPS, Math.max(1, Math.round(num(p.length))));
          const step = (tick / div) % length;
          const next = sequence[step].filter((l) => l < LANES.length);
          if (p.entry === 'restart') {
            for (const lane of next) if (!lanes.includes(lane)) emit(LANES[lane].toLowerCase(), { type: 'reset', time: event.time });
          }
          lanes = next;
          played.push({ step, lanes, time: event.time });
          if (played.length > 8) played.shift();
        }
        for (const lane of lanes) emit(LANES[lane].toLowerCase(), event);
      },
      getStatus() {
        const now = ctx.currentTime;
        const current = running() ? played.findLast((s) => s.time <= now) : undefined;
        // Status values are numbers, so the playing lanes travel as a bit mask.
        const mask = current?.lanes.reduce((m, l) => m | (1 << l), 0);
        return { playing: running(), step: current?.step, values: mask === undefined ? undefined : { lanes: mask } };
      },
      dispose() {},
    };
  },
};
