import { parsePattern, STEPS } from '../pattern';
import type { ModuleDefinition } from '../types';
import { num } from '../util';

/** One output, and one row of the grid, per lane. */
export const LANES = ['A', 'B', 'C', 'D'] as const;

/**
 * Decides what plays, in front of the sequencers. It takes one clock and
 * steps through a song: each step lasts STEP LENGTH ticks (16 sixteenths: a
 * bar) and is a set of lanes, A–D: one, several at once (a chord of
 * sequences), or none (silence). Each output is that clock, gated: ticks pass
 * to a lane only while the song has it. Patch each output straight into a
 * Sequencer's CLK and only the chosen sequencers play; the others wait where
 * they are. (A Valve does the same gating as a module of its own, for any
 * clock and any gate.) LENGTH sets where the song loops.
 *
 * Resets travel with the ticks: a reset on CLK starts the song over and goes
 * down every lane, so the sequencers behind it line up too. ON SWITCH chooses
 * what a sequencer does when its lane comes back in: RESTART sends it a reset
 * first (it plays from the top, like launching a clip), RESUME doesn't (it
 * carries on where it paused, like unmuting).
 */
export const arranger: ModuleDefinition = {
  type: 'arranger',
  label: 'Arranger',
  category: 'control',
  description:
    'Steps through a song on its clock, and passes that clock to the lanes (A–D) each step picks: one, several, or none. Patch lanes into Sequencers’ CLK.',
  inputs: [{ id: 'clock', label: 'Clk', kind: 'trigger' }],
  outputs: LANES.map((lane) => ({ id: lane.toLowerCase(), label: lane, kind: 'trigger' as const })),
  params: [
    // Same format as a sequencer pattern: each step holds any set of lanes (rows).
    { id: 'sequence', type: 'data', default: '0,0,1,1,0,0,1,0+1' },
    { id: 'length', label: 'Length', type: 'number', min: 1, max: STEPS, default: 8, integer: true },
    { id: 'stepLength', label: 'Step len', type: 'number', min: 1, max: 64, default: 16, integer: true },
    { id: 'entry', label: 'On switch', type: 'enum', options: ['restart', 'resume'], default: 'restart' },
  ],
  // Nothing choosing: every lane gets the clock.
  bypass: Object.fromEntries(LANES.map((lane) => [lane.toLowerCase(), 'clock'])),
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let sequence = parsePattern(String(p.sequence));
    /** Ticks into the current step, and steps since the last reset. */
    let ticksInStep = 0;
    let steps = 0;
    let lastTick: number | null = null;
    let period = 0.125;
    /** The lanes ticks go to now. */
    let lanes: number[] = [];
    const played: { step: number; lanes: number[]; time: number }[] = [];
    const running = () => lastTick !== null && ctx.currentTime - lastTick < period * 2 + 0.05;
    const whole = (id: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(num(p[id]))));

    const startStep = (time: number) => {
      const step = steps++ % whole('length', 1, STEPS);
      const next = sequence[step].filter((l) => l < LANES.length);
      // Lanes going out hear it before the ones coming in start.
      for (const lane of lanes) if (!next.includes(lane)) emit(LANES[lane].toLowerCase(), { type: 'stop', time });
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
      onEvent(port, event) {
        if (port !== 'clock') return;
        if (event.type === 'reset') {
          // Start the song over, and pass the reset down every lane.
          ticksInStep = 0;
          steps = 0;
          lanes = [];
          for (const lane of LANES) emit(lane.toLowerCase(), event);
          return;
        }
        if (event.type === 'stop') {
          for (const lane of lanes) emit(LANES[lane].toLowerCase(), event);
          return;
        }
        if (event.type !== 'trigger') return;
        if (lastTick !== null && event.time > lastTick && event.time - lastTick < 2) period = event.time - lastTick;
        lastTick = event.time;
        if (ticksInStep === 0) startStep(event.time);
        ticksInStep = (ticksInStep + 1) % whole('stepLength', 1, 64);
        for (const lane of lanes) emit(LANES[lane].toLowerCase(), event);
      },
      setPatched(inputs) {
        if (inputs.has('clock')) return;
        for (const lane of lanes) emit(LANES[lane].toLowerCase(), { type: 'stop', time: ctx.currentTime });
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
