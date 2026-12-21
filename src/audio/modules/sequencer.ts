import { parsePattern, STEPS } from '../pattern';
import type { ModuleDefinition } from '../types';
import { num } from '../util';

/** How far ahead notes are scheduled, and how often the scheduler wakes up. */
const LOOKAHEAD = 0.12;
const INTERVAL_MS = 25;

/**
 * A 16-step sequencer playing sixteenth notes. Each step holds a note, a
 * chord, or nothing; a chord's notes all start and end together.
 *
 * Timers on the main thread are imprecise, so notes aren't played "now":
 * a timer wakes every 25 ms and emits every note due in the next 120 ms with
 * its exact AudioContext time, and receiving modules schedule against that.
 */
export const sequencer: ModuleDefinition = {
  type: 'sequencer',
  label: 'Sequencer',
  category: 'control',
  description: 'A 16-step sequencer. Click the grid to place notes; stack several in a step for a chord. Press play.',
  inputs: [],
  outputs: [{ id: 'notes', label: 'Notes', kind: 'note' }],
  params: [
    { id: 'pattern', type: 'data', default: '0+3+7,,7,,12,10,7,,5+8+12,,3,,7,5,3,' },
    { id: 'tempo', label: 'Tempo', type: 'number', min: 40, max: 240, default: 120, unit: 'bpm' },
    { id: 'gate', label: 'Gate', type: 'number', min: 0.05, max: 1, default: 0.5 },
    { id: 'octave', label: 'Octave', type: 'enum', options: ['1', '2', '3', '4', '5', '6'], default: '3' },
  ],
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let pattern = parsePattern(String(p.pattern));
    let playing = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    let nextStep = 0;
    let nextTime = 0;
    /** Recently scheduled steps, so the UI can show which one is sounding. */
    const scheduled: { step: number; time: number }[] = [];

    const stepDuration = () => 60 / num(p.tempo) / 4;

    const schedule = () => {
      while (nextTime < ctx.currentTime + LOOKAHEAD) {
        const end = nextTime + stepDuration() * num(p.gate);
        const notes = pattern[nextStep].map((offset) => 12 * (num(p.octave) + 1) + offset);
        // All of a chord's note-ons before any note-off, so receivers see the whole chord.
        for (const note of notes) emit('notes', { type: 'noteOn', note, velocity: 1, time: nextTime });
        for (const note of notes) emit('notes', { type: 'noteOff', note, time: end });
        scheduled.push({ step: nextStep, time: nextTime });
        if (scheduled.length > 8) scheduled.shift();
        nextTime += stepDuration();
        nextStep = (nextStep + 1) % STEPS;
      }
    };

    const stop = () => {
      clearInterval(timer);
      playing = false;
      scheduled.length = 0;
    };

    return {
      inputs: {},
      outputs: {},
      setParam(id, value) {
        p[id] = value;
        if (id === 'pattern') pattern = parsePattern(String(value));
      },
      command(name) {
        if (name === 'play' && !playing) {
          playing = true;
          nextStep = 0;
          nextTime = ctx.currentTime + 0.05;
          schedule();
          timer = setInterval(schedule, INTERVAL_MS);
        } else if (name === 'stop') {
          stop();
        }
      },
      getStatus() {
        const now = ctx.currentTime;
        const current = scheduled.findLast((s) => s.time <= now);
        return { playing, step: playing ? current?.step : undefined };
      },
      dispose: stop,
    };
  },
};
