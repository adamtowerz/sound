import { parseSlots, SLOT_NAMES, slotOfNote, STEPS } from '../pattern';
import type { ModuleDefinition } from '../types';
import { num } from '../util';

/** Clock divisions: how many clock ticks each step lasts. */
export const DIVISIONS = ['1', '2', '4', '8', '16'] as const;

/**
 * A 16-step sequencer with four pattern slots (A–D). It has no clock of its
 * own: each tick on CLK (a Clock's sixteenths, divided by DIV) plays the next
 * step, at the tick's exact time. Each step holds a note, a chord, or nothing.
 *
 * The playing slot is the PATTERN knob, or, with a cable patched into
 * PATTERN, the last note received there (C = A, C♯ = B, …). Either way a
 * change takes effect at the start of the next loop, so patterns stay whole.
 * END fires each time the loop comes round, for chaining.
 */
export const sequencer: ModuleDefinition = {
  type: 'sequencer',
  label: 'Sequencer',
  category: 'control',
  description:
    'A 16-step sequencer with four patterns, stepped by a Clock. Stack notes in a step for a chord. Patch notes into PATTERN to choose patterns (C = A, C♯ = B, …).',
  inputs: [
    { id: 'clock', label: 'Clk', kind: 'trigger' },
    { id: 'reset', label: 'Reset', kind: 'trigger' },
    { id: 'select', label: 'Pattern', kind: 'note', param: 'slot' },
  ],
  outputs: [
    { id: 'notes', label: 'Notes', kind: 'note' },
    { id: 'end', label: 'End', kind: 'trigger' },
  ],
  params: [
    { id: 'pattern', type: 'data', default: '0+3+7,,7,,12,10,7,,5+8+12,,3,,7,5,3,|3+7+10,,10,,12,10,7,,0+3+7,,7,,3,5,7,||' },
    { id: 'slot', label: 'Pattern', type: 'enum', options: SLOT_NAMES, default: 'A' },
    { id: 'gate', label: 'Gate', type: 'number', min: 0.05, max: 1, default: 0.5 },
    { id: 'div', label: 'Div', type: 'enum', options: DIVISIONS, default: '1' },
    { id: 'octave', label: 'Octave', type: 'enum', options: ['1', '2', '3', '4', '5', '6'], default: '3' },
  ],
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let slots = parseSlots(String(p.pattern));
    const slotIndex = (name: unknown) => Math.max(0, SLOT_NAMES.indexOf(String(name) as (typeof SLOT_NAMES)[number]));
    let playing = slotIndex(p.slot);
    /** A slot chosen for the next loop, and when it was chosen. */
    let pending: { slot: number; time: number } | null = null;
    let selectPatched = false;

    /** Clock ticks since the last reset. */
    let ticks = 0;
    let lastTick: number | null = null;
    /** Seconds between clock ticks, measured. */
    let period = 0.125;
    /** Whether a step has played since the last reset, so END only fires on a wrap. */
    let looped = false;
    /** Recently played steps, so the UI can show which one is sounding. */
    const played: { step: number; time: number }[] = [];

    const running = () => lastTick !== null && ctx.currentTime - lastTick < 1;

    const onClock = (time: number) => {
      if (lastTick !== null && time > lastTick) period = time - lastTick;
      lastTick = time;
      const div = num(p.div) || 1;
      const tick = ticks++;
      if (tick % div !== 0) return;
      const step = (tick / div) % STEPS;
      if (step === 0) {
        if (looped) emit('end', { type: 'trigger', time });
        if (pending && pending.time <= time + 1e-6) {
          playing = pending.slot;
          pending = null;
        }
      }
      looped = true;
      const end = time + period * div * num(p.gate);
      const notes = slots[playing][step].map((offset) => 12 * (num(p.octave) + 1) + offset);
      // All of a chord's note-ons before any note-off, so receivers see the whole chord.
      for (const note of notes) emit('notes', { type: 'noteOn', note, velocity: 1, time });
      for (const note of notes) emit('notes', { type: 'noteOff', note, time: end });
      played.push({ step, time });
      if (played.length > 8) played.shift();
    };

    /** Choose the slot for the next loop; straight away if nothing is playing. */
    const choose = (slot: number, time: number) => {
      if (running()) pending = { slot, time };
      else {
        playing = slot;
        pending = null;
      }
    };

    return {
      inputs: {},
      outputs: {},
      setParam(id, value) {
        p[id] = value;
        if (id === 'pattern') slots = parseSlots(String(value));
        // The knob chooses the pattern only while no cable does.
        if (id === 'slot' && !selectPatched) choose(slotIndex(value), ctx.currentTime);
      },
      setPatched(inputs) {
        const was = selectPatched;
        selectPatched = inputs.has('select');
        if (was && !selectPatched) choose(slotIndex(p.slot), ctx.currentTime);
      },
      onEvent(port, event) {
        if (port === 'clock' && event.type === 'trigger') onClock(event.time);
        else if (port === 'reset' && event.type === 'trigger') {
          ticks = 0;
          looped = false;
        } else if (port === 'select' && event.type === 'noteOn') choose(slotOfNote(event.note), event.time);
      },
      getStatus() {
        const now = ctx.currentTime;
        const current = running() ? played.findLast((s) => s.time <= now) : undefined;
        return { playing: running(), step: current?.step, values: { slot: playing } };
      },
      dispose() {},
    };
  },
};
