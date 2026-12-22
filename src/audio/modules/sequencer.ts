import { parseNotes, STEPS } from '../pattern';
import type { ModuleDefinition } from '../types';
import { num } from '../util';

/**
 * A 16-step sequencer: one pattern, played one step per tick on CLK, at the
 * tick's exact time (a Rate in front of CLK changes how fast that is). Each
 * step starts a note, a chord, or nothing, and each note lasts one or more
 * steps, sounding for GATE of its last one. It has no clock of its own, so whatever feeds CLK decides when (and
 * whether) it plays: a Clock directly, or an Arranger that routes ticks to
 * one sequencer at a time. Without ticks it simply waits where it is.
 * A reset, arriving on CLK with the ticks or on RESET from anywhere, goes back
 * to the first step. END fires each time the loop comes round.
 *
 * Notes end by counting ticks, not by a time worked out when they start: that
 * keeps them right through tempo changes, and sends every event in time order,
 * which receivers rely on. A reset or stop lets go of whatever is held.
 */
export const sequencer: ModuleDefinition = {
  type: 'sequencer',
  label: 'Sequencer',
  category: 'control',
  description: 'A 16-step sequencer, stepped by ticks on CLK. Click the grid to place notes; drag a note’s right edge to hold it for longer, and stack several in a step for a chord.',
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
    { id: 'octave', label: 'Octave', type: 'enum', options: ['1', '2', '3', '4', '5', '6'], default: '3' },
  ],
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let pattern = parseNotes(String(p.pattern));
    /** Steps since the last reset. */
    let ticks = 0;
    let lastTick: number | null = null;
    /** Seconds between clock ticks, measured; and the last gap seen, used or not. */
    let period = 0.125;
    let lastGap = 0;
    /** Notes sounding: the note sent, where it is in the pattern, and how many steps it has played. */
    let held: { note: number; step: number; pitch: number; age: number }[] = [];
    /** Whether a step has played since the last reset, so END only fires on a wrap. */
    let looped = false;
    /** Recently played steps, so the UI can show which one is sounding. */
    const played: { step: number; time: number }[] = [];

    // Ticks arrive a little ahead of time; missing a couple means nothing is feeding CLK now.
    const running = () => lastTick !== null && ctx.currentTime - lastTick < period * 2 + 0.05;

    /** Ends the held notes that match (all of them, by default). */
    const release = (time: number, which: (h: (typeof held)[number]) => boolean = () => true) => {
      const ending = held.filter(which);
      held = held.filter((h) => !ending.includes(h));
      for (const { note } of ending) emit('notes', { type: 'noteOff', note, time });
    };

    const onClock = (time: number) => {
      // Ticks can pause (an Arranger routing them elsewhere); keep the last real
      // period then. A long gap that repeats is a slow clock, not a pause.
      if (lastTick !== null && time > lastTick) {
        const gap = time - lastTick;
        if (gap < 1 || Math.abs(gap - lastGap) < gap * 0.1) period = gap;
        lastGap = gap;
      }
      lastTick = time;
      const step = ticks++ % STEPS;
      if (step === 0 && looped) emit('end', { type: 'trigger', time });
      looped = true;
      const starting = pattern[step].map(({ pitch }) => ({ note: 12 * (num(p.octave) + 1) + pitch, step, pitch, age: 0 }));
      // Lengths are read from the pattern as it is now, so edits to a sounding note take effect.
      const length = (h: (typeof held)[number]) => pattern[h.step].find((n) => n.pitch === h.pitch)?.length ?? 0;
      for (const h of held) h.age++;
      // Shortened, erased, or about to be played again: end now.
      release(time, (h) => h.age >= length(h) || starting.some((s) => s.note === h.note));
      // All of a chord's note-ons before any note-off, so receivers see the whole chord.
      for (const { note } of starting) emit('notes', { type: 'noteOn', note, velocity: 1, time });
      held.push(...starting);
      release(time + period * num(p.gate), (h) => h.age === length(h) - 1);
      played.push({ step, time });
      if (played.length > 8) played.shift();
    };

    return {
      inputs: {},
      outputs: {},
      setParam(id, value) {
        p[id] = value;
        if (id === 'pattern') pattern = parseNotes(String(value));
      },
      onEvent(port, event) {
        if (event.type !== 'trigger' && event.type !== 'reset') {
          if (port === 'clock' && event.type === 'stop') release(event.time);
          return;
        }
        if (port === 'clock' && event.type === 'trigger') onClock(event.time);
        else if (port === 'clock' || port === 'reset') {
          // A reset on CLK, or any trigger on RESET (e.g. another sequencer's END).
          release(event.time);
          ticks = 0;
          looped = false;
        }
      },
      setPatched(inputs) {
        // Unplugged mid-note: no tick or stop is coming to end it.
        if (!inputs.has('clock')) release(ctx.currentTime);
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
