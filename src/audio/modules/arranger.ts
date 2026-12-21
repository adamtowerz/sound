import { parsePattern, STEPS } from '../pattern';
import type { ModuleDefinition } from '../types';
import { num } from '../util';

/** One output, and one row of the grid, per lane. */
export const LANES = ['A', 'B', 'C', 'D'] as const;

/**
 * Decides what plays, in front of the sequencers: a clock router. Each of its
 * steps is a set of lanes, A–D: one, several at once (a chord of sequences),
 * or none (silence). The ticks arriving on CLK go to every output in the
 * current step's set. Patch each output into a different Sequencer's CLK and
 * only the chosen sequencers advance; the others wait where they are.
 *
 * STEP moves the song on, so how long a step lasts is up to whatever feeds
 * it: a Clock through a Rate at ÷16 makes each step a bar, a Sequencer's END
 * makes it one pass of that pattern. With nothing in STEP, every CLK tick is
 * a step. LENGTH sets where the song loops.
 *
 * Resets travel with the ticks: a reset arriving on CLK, STEP or RESET starts
 * the song over and goes down every lane, so the sequencers behind it line up
 * too. ON SWITCH chooses what a sequencer does when its lane comes back in:
 * RESTART sends it a reset first (it plays from the top, like launching a
 * clip), RESUME doesn't (it carries on where it paused, like unmuting).
 */
export const arranger: ModuleDefinition = {
  type: 'arranger',
  label: 'Arranger',
  category: 'control',
  description:
    'Routes the ticks on CLK to its outputs (A–D): each step picks any set of lanes, so the sequencers patched there play. STEP moves to the next step.',
  inputs: [
    { id: 'clock', label: 'Clk', kind: 'trigger' },
    { id: 'step', label: 'Step', kind: 'trigger' },
    { id: 'reset', label: 'Reset', kind: 'trigger' },
  ],
  outputs: LANES.map((lane) => ({ id: lane.toLowerCase(), label: lane, kind: 'trigger' as const })),
  params: [
    // Same format as a sequencer pattern: each step holds any set of lanes (rows).
    { id: 'sequence', type: 'data', default: '0,0,1,1,0,0,1,0+1' },
    { id: 'length', label: 'Length', type: 'number', min: 1, max: STEPS, default: 8, integer: true },
    { id: 'entry', label: 'On switch', type: 'enum', options: ['restart', 'resume'], default: 'restart' },
  ],
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let sequence = parsePattern(String(p.sequence));
    let stepPatched = false;
    /** Steps since the last reset; the first STEP after a reset is step 0. */
    let steps = 0;
    let lastTick: number | null = null;
    /** The lanes ticks go to now. */
    let lanes: number[] = [];
    const played: { step: number; lanes: number[]; time: number }[] = [];
    const running = () => lastTick !== null && ctx.currentTime - lastTick < 1;

    const reset = (time: number) => {
      steps = 0;
      lanes = [];
      for (const lane of LANES) emit(lane.toLowerCase(), { type: 'reset', time });
    };

    const advance = (time: number) => {
      const length = Math.min(STEPS, Math.max(1, Math.round(num(p.length))));
      const step = steps++ % length;
      const next = sequence[step].filter((l) => l < LANES.length);
      if (p.entry === 'restart') {
        for (const lane of next) if (!lanes.includes(lane)) emit(LANES[lane].toLowerCase(), { type: 'reset', time });
      }
      lanes = next;
      played.push({ step, lanes, time });
      if (played.length > 8) played.shift();
    };

    return {
      inputs: {},
      outputs: {},
      setParam(id, value) {
        p[id] = value;
        if (id === 'sequence') sequence = parsePattern(String(value));
      },
      setPatched(inputs) {
        stepPatched = inputs.has('step');
      },
      onEvent(port, event) {
        if (event.type !== 'trigger' && event.type !== 'reset') return;
        if (port === 'reset' || event.type === 'reset') {
          // A reset on any input (or any trigger on RESET) starts the song over.
          if (port === 'reset' || port === 'clock' || port === 'step') reset(event.time);
          return;
        }
        if (port === 'step') advance(event.time);
        if (port !== 'clock') return;
        lastTick = event.time;
        if (!stepPatched) advance(event.time);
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
