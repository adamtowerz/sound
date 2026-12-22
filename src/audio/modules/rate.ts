import type { ModuleDefinition } from '../types';
import { num } from '../util';

/** Seconds between input ticks, assumed until two have arrived. */
const DEFAULT_PERIOD = 0.125;

/**
 * Changes the rate of a clock: ticks out = ticks in × MULT ÷ DIV. ÷16 turns
 * sixteenths into bars, ×2 doubles time, 3:2 plays triplets, and so on.
 * SWING delays every second output tick by a fraction of a step; SHIFT moves
 * which input tick a division lands on. Resets pass straight through and
 * line the output back up with the input.
 *
 * Output ticks that fall between input ticks are placed using the measured
 * spacing of the input, so a multiplied clock follows tempo changes a tick
 * late (and, before two ticks have arrived, assumes sixteenths at 120 bpm).
 * Everything is counted in whole ticks, so it never drifts.
 */
export const rate: ModuleDefinition = {
  type: 'rate',
  label: 'Rate',
  category: 'control',
  description: 'Changes a clock’s rate: ticks out = ticks in × MULT ÷ DIV, with swing and shift. Resets pass through.',
  inputs: [{ id: 'clock', label: 'Clk', kind: 'trigger' }],
  outputs: [{ id: 'out', label: 'Clk', kind: 'trigger' }],
  params: [
    { id: 'mult', label: 'Mult', type: 'number', min: 1, max: 16, default: 1, integer: true },
    { id: 'div', label: 'Div', type: 'number', min: 1, max: 16, default: 1, integer: true },
    { id: 'swing', label: 'Swing', type: 'number', min: 0, max: 0.9, default: 0 },
    { id: 'shift', label: 'Shift', type: 'number', min: 0, max: 15, default: 0, integer: true },
  ],
  bypass: { out: 'clock' },
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    const whole = (id: string, min: number) => Math.max(min, Math.round(num(p[id])));
    /** Input ticks since the last reset, and the index of the next output tick. */
    let k = 0;
    let j = 0;
    let lastTick: number | null = null;
    let period = DEFAULT_PERIOD;
    /** The latest tick sent: with swing it can be after the next input event. */
    let lastOut = 0;

    /**
     * Output tick j sits at input position shift + j × div / mult (in input
     * ticks). Kept in integers: position × mult = shift × mult + j × div.
     */
    const at = (index: number) => whole('shift', 0) * whole('mult', 1) + index * whole('div', 1);
    /** After the ratio or shift changes, carry on from the first output tick not yet due. */
    const resync = () => {
      const mult = whole('mult', 1);
      j = Math.max(0, Math.ceil((k * mult - whole('shift', 0) * mult) / whole('div', 1)));
    };

    const onTick = (time: number) => {
      if (lastTick !== null && time > lastTick && time - lastTick < 2) period = time - lastTick;
      lastTick = time;
      const mult = whole('mult', 1);
      const div = whole('div', 1);
      const outPeriod = (period * div) / mult;
      // Every output tick due in [k, k + 1) input ticks.
      while (at(j) < (k + 1) * mult) {
        const offset = at(j) - k * mult;
        if (offset >= 0) {
          const swing = j % 2 === 1 ? num(p.swing) * outPeriod : 0;
          lastOut = time + (offset / mult) * period + swing;
          emit('out', { type: 'trigger', time: lastOut });
        }
        j++;
      }
      k++;
    };

    return {
      inputs: {},
      outputs: {},
      setParam(id, value) {
        p[id] = value;
        if (id === 'mult' || id === 'div' || id === 'shift') resync();
      },
      onEvent(port, event) {
        if (port !== 'clock') return;
        if (event.type === 'reset') {
          k = 0;
          j = 0;
          emit('out', event);
        } else if (event.type === 'stop') emit('out', { type: 'stop', time: Math.max(event.time, lastOut) });
        else if (event.type === 'trigger') onTick(event.time);
      },
      setPatched(inputs) {
        if (!inputs.has('clock')) emit('out', { type: 'stop', time: Math.max(ctx.currentTime, lastOut) });
      },
      getStatus() {
        const running = lastTick !== null && ctx.currentTime - lastTick < period * 2 + 0.05;
        return { playing: running, step: running ? k : undefined };
      },
      dispose() {},
    };
  },
};
