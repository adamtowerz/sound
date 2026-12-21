import { parsePattern, STEPS } from '../pattern';
import type { ModuleDefinition } from '../types';
import { num } from '../util';

/** Clock divisions: how many clock ticks each step lasts. */
export const DIVISIONS = ['1', '2', '4', '8', '16'] as const;

/**
 * A 16-step sequencer: one pattern, played one step per tick on CLK (divided
 * by DIV), at the tick's exact time. Each step holds a note, a chord, or
 * nothing. It has no clock of its own, so whatever feeds CLK decides when (and
 * whether) it plays: a Clock directly, or an Arranger that routes ticks to
 * one sequencer at a time. Without ticks it simply waits where it is.
 * A reset, arriving on CLK with the ticks or on RESET from anywhere, goes back
 * to the first step. END fires each time the loop comes round.
 */
export const sequencer: ModuleDefinition = {
  type: 'sequencer',
  label: 'Sequencer',
  category: 'control',
  description: 'A 16-step sequencer, stepped by ticks on CLK. Click the grid to place notes; stack several in a step for a chord.',
  inputs: [
    { id: 'clock', label: 'Clk', kind: 'trigger' },
    { id: 'reset', label: 'Reset', kind: 'trigger' },
  ],
  outputs: [
    { id: 'notes', label: 'Notes', kind: 'note' },
    { id: 'end', label: 'End', kind: 'trigger' },
  ],
  params: [
    { id: 'pattern', type: 'data', default: '0+3+7,,7,,12,10,7,,5+8+12,,3,,7,5,3,' },
    { id: 'gate', label: 'Gate', type: 'number', min: 0.05, max: 1, default: 0.5 },
    { id: 'div', label: 'Div', type: 'enum', options: DIVISIONS, default: '1' },
    { id: 'octave', label: 'Octave', type: 'enum', options: ['1', '2', '3', '4', '5', '6'], default: '3' },
  ],
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let pattern = parsePattern(String(p.pattern));
    /** Clock ticks since the last reset. */
    let ticks = 0;
    let lastTick: number | null = null;
    /** Seconds between clock ticks, measured. */
    let period = 0.125;
    /** Whether a step has played since the last reset, so END only fires on a wrap. */
    let looped = false;
    /** Recently played steps, so the UI can show which one is sounding. */
    const played: { step: number; time: number }[] = [];

    // Ticks arrive a little ahead of time; missing a couple means nothing is feeding CLK now.
    const running = () => lastTick !== null && ctx.currentTime - lastTick < period * 2 + 0.05;

    const onClock = (time: number) => {
      // Ticks can pause (an Arranger routing them elsewhere); keep the last real period then.
      if (lastTick !== null && time > lastTick && time - lastTick < 1) period = time - lastTick;
      lastTick = time;
      const div = num(p.div) || 1;
      const tick = ticks++;
      if (tick % div !== 0) return;
      const step = (tick / div) % STEPS;
      if (step === 0 && looped) emit('end', { type: 'trigger', time });
      looped = true;
      const end = time + period * div * num(p.gate);
      const notes = pattern[step].map((offset) => 12 * (num(p.octave) + 1) + offset);
      // All of a chord's note-ons before any note-off, so receivers see the whole chord.
      for (const note of notes) emit('notes', { type: 'noteOn', note, velocity: 1, time });
      for (const note of notes) emit('notes', { type: 'noteOff', note, time: end });
      played.push({ step, time });
      if (played.length > 8) played.shift();
    };

    return {
      inputs: {},
      outputs: {},
      setParam(id, value) {
        p[id] = value;
        if (id === 'pattern') pattern = parsePattern(String(value));
      },
      onEvent(port, event) {
        if (event.type !== 'trigger' && event.type !== 'reset') return;
        if (port === 'clock' && event.type === 'trigger') onClock(event.time);
        else if (port === 'clock' || port === 'reset') {
          // A reset on CLK, or any trigger on RESET (e.g. another sequencer's END).
          ticks = 0;
          looped = false;
        }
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
