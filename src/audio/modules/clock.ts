import type { ModuleDefinition } from '../types';
import { num } from '../util';

/** How far ahead ticks are scheduled, and how often the scheduler wakes up. */
const LOOKAHEAD = 0.12;
const INTERVAL_MS = 25;

/**
 * The source of time: a tick every sixteenth note at TEMPO on CLK, with a
 * reset just before the first one, so a single CLK cable both steps and
 * lines up whatever it drives. RESET sends the reset on its own too, for
 * modules clocked from elsewhere. Everything clocked from it stays in time.
 *
 * Timers on the main thread are imprecise, so ticks aren't sent "now": a
 * timer wakes every 25 ms and emits every tick due in the next 120 ms with
 * its exact AudioContext time, and receiving modules schedule against that.
 */
export const clock: ModuleDefinition = {
  type: 'clock',
  label: 'Clock',
  category: 'control',
  description: 'Sends a tick every sixteenth note at the tempo on CLK, with a reset when it starts (also on RESET). Press play.',
  inputs: [],
  outputs: [
    { id: 'clock', label: 'Clk', kind: 'trigger' },
    { id: 'reset', label: 'Reset', kind: 'trigger' },
  ],
  params: [{ id: 'tempo', label: 'Tempo', type: 'number', min: 40, max: 240, default: 120, unit: 'bpm' }],
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let playing = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    let nextTick = 0;
    let nextTime = 0;
    /** Recently sent ticks, so the UI can show the position. */
    const sent: { tick: number; time: number }[] = [];

    const schedule = () => {
      while (nextTime < ctx.currentTime + LOOKAHEAD) {
        emit('clock', { type: 'trigger', time: nextTime });
        sent.push({ tick: nextTick, time: nextTime });
        if (sent.length > 8) sent.shift();
        // Read the tempo every tick, so a cable into TEMPO bends time smoothly.
        nextTime += 60 / num(p.tempo) / 4;
        nextTick++;
      }
    };

    const stop = () => {
      clearInterval(timer);
      playing = false;
      sent.length = 0;
    };

    return {
      inputs: {},
      outputs: {},
      setParam(id, value) {
        p[id] = value;
      },
      command(name) {
        if (name === 'play' && !playing) {
          playing = true;
          nextTick = 0;
          nextTime = ctx.currentTime + 0.05;
          emit('clock', { type: 'reset', time: nextTime });
          emit('reset', { type: 'reset', time: nextTime });
          schedule();
          timer = setInterval(schedule, INTERVAL_MS);
        } else if (name === 'stop' && playing) {
          stop();
          // Ticks already sent still play; the stop falls where the next would have.
          emit('clock', { type: 'stop', time: nextTime });
        }
      },
      getStatus() {
        const now = ctx.currentTime;
        const current = sent.findLast((s) => s.time <= now);
        return { playing, step: playing ? current?.tick : undefined };
      },
      dispose: stop,
    };
  },
};
