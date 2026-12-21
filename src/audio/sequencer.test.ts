import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventRanks } from './graph';
import { arranger } from './modules/arranger';
import { clock } from './modules/clock';
import { sequencer } from './modules/sequencer';
import { formatPattern, formatSlots, parsePattern, parseSlots, slotOfNote, SLOTS, STEPS, toggleNote } from './pattern';
import type { ModuleDefinition, ModuleEvent, ModuleInstance, NoteEvent } from './types';
import { defaultParams } from './util';

describe('pattern', () => {
  it('round-trips steps and rests', () => {
    const text = '0,,7,,12,10,7,,5,,3,,7,5,3,';
    expect(formatPattern(parsePattern(text))).toBe(text);
  });

  it('pads short patterns and drops out-of-range pitches', () => {
    const p = parsePattern('3,99,-1,x');
    expect(p).toHaveLength(STEPS);
    expect(p.slice(0, 5)).toEqual([[3], [], [], [], []]);
  });

  it('holds chords: several notes in a step, sorted and without duplicates', () => {
    const p = parsePattern('7+0+3,,12+12+99');
    expect(p.slice(0, 3)).toEqual([[0, 3, 7], [], [12]]);
    expect(formatPattern(p)).toBe('0+3+7,,12' + ','.repeat(STEPS - 3));
  });

  it('toggles single notes in and out of a step', () => {
    expect(toggleNote([0, 7], 3)).toEqual([0, 3, 7]);
    expect(toggleNote([0, 3, 7], 3)).toEqual([0, 7]);
  });

  it('keeps four slots; a pattern saved before slots is slot A', () => {
    const slots = parseSlots('0,,7');
    expect(slots).toHaveLength(SLOTS);
    expect(slots[0].slice(0, 3)).toEqual([[0], [], [7]]);
    expect(slots[1].every((s) => s.length === 0)).toBe(true);
    expect(parseSlots(formatSlots(parseSlots('0|3+7|12')))).toEqual(parseSlots('0|3+7|12'));
  });

  it('picks slots by pitch class: C is A, C♯ is B …', () => {
    expect([60, 61, 62, 63, 64].map(slotOfNote)).toEqual([0, 1, 2, 3, 0]);
  });
});

/** A module created against a fake clock, collecting what it emits. */
function make(def: ModuleDefinition, ctx: { currentTime: number }, params: Record<string, number | string> = {}) {
  const out: { port: string; event: ModuleEvent }[] = [];
  const instance: ModuleInstance = def.create(
    { ctx: ctx as AudioContext, destination: null!, emit: (port, event) => out.push({ port, event }) },
    { ...defaultParams(def), ...params },
  );
  return { instance, out, notes: () => out.filter((o) => o.port === 'notes').map((o) => o.event as NoteEvent) };
}

const tick = (m: ModuleInstance, time: number, port = 'clock') => m.onEvent!(port, { type: 'trigger', time });
const ons = (events: NoteEvent[]) => events.filter((e) => e.type === 'noteOn');

describe('sequencer', () => {
  const ctx = { currentTime: 0 };
  beforeEach(() => (ctx.currentTime = 0));

  it('plays a step on each clock tick, with gate-length notes', () => {
    const seq = make(sequencer, ctx, { pattern: '0,2,4,5', gate: 0.5, octave: '3' });
    for (let i = 0; i < 4; i++) tick(seq.instance, 1 + i * 0.125);
    expect(ons(seq.notes()).map((e) => e.note)).toEqual([48, 50, 52, 53]);
    expect(ons(seq.notes())[1].time).toBeCloseTo(1.125);
    const firstOff = seq.notes().find((e) => e.type === 'noteOff')!;
    expect(firstOff.time - 1).toBeCloseTo(0.0625); // gate × the tick period
  });

  it('divides the clock', () => {
    const seq = make(sequencer, ctx, { pattern: '0,2,4,5', div: '2' });
    for (let i = 0; i < 4; i++) tick(seq.instance, i * 0.125);
    expect(ons(seq.notes()).map((e) => e.note)).toEqual([48, 50]);
  });

  it('plays a chord’s notes together: every note-on before any note-off', () => {
    const seq = make(sequencer, ctx, { pattern: '0+4+7' });
    tick(seq.instance, 0);
    expect(seq.notes().map((e) => e.type)).toEqual(['noteOn', 'noteOn', 'noteOn', 'noteOff', 'noteOff', 'noteOff']);
  });

  it('starts over on reset, and fires END each time the loop comes round', () => {
    const seq = make(sequencer, ctx, { pattern: '0,2' });
    for (let i = 0; i < STEPS + 1; i++) tick(seq.instance, i * 0.1);
    const ends = seq.out.filter((o) => o.port === 'end');
    expect(ends.map((o) => o.event.time)).toEqual([STEPS * 0.1]);
    tick(seq.instance, 0, 'reset');
    tick(seq.instance, 5);
    expect(ons(seq.notes()).at(-1)!.note).toBe(48);
    expect(seq.out.filter((o) => o.port === 'end')).toHaveLength(1);
  });

  it('switches pattern from PATTERN notes at the start of the next loop', () => {
    const seq = make(sequencer, ctx, { pattern: '0|7' });
    seq.instance.setPatched!(new Set(['select', 'clock']));
    tick(seq.instance, 0); // loop 1, step 0: A
    seq.instance.onEvent!('select', { type: 'noteOn', note: 61, velocity: 1, time: 0.5 }); // C♯ = B
    for (let i = 1; i <= STEPS; i++) tick(seq.instance, i * 0.1);
    expect(ons(seq.notes()).map((e) => e.note)).toEqual([48, 55]); // B from loop 2
  });

  it('follows the PATTERN knob only while no cable is patched into PATTERN', () => {
    const seq = make(sequencer, ctx, { pattern: '0|7' });
    seq.instance.setPatched!(new Set(['select']));
    seq.instance.setParam('slot', 'B');
    tick(seq.instance, 0);
    expect(ons(seq.notes()).at(-1)!.note).toBe(48);
    seq.instance.setPatched!(new Set());
    ctx.currentTime = 10; // stopped: takes effect straight away
    seq.instance.setParam('slot', 'B');
    tick(seq.instance, 0, 'reset');
    tick(seq.instance, 20);
    expect(ons(seq.notes()).at(-1)!.note).toBe(55);
  });
});

describe('arranger', () => {
  const ctx = { currentTime: 0 };

  it('sends one pattern choice per bar, holding on empty steps, and loops at its last choice', () => {
    const arr = make(arranger, ctx, { sequence: '0,,1,3', div: '16' });
    for (let i = 0; i < 16 * 6; i++) tick(arr.instance, i * 0.1);
    const choices = arr.out.filter((o) => o.event.type === 'noteOn').map((o) => [(o.event as NoteEvent).note - 60, Math.round(o.event.time * 10) / 16]);
    expect(choices).toEqual([[0, 0], [1, 2], [3, 3], [0, 4]]);
  });
});

describe('clock', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resets on play, then ticks sixteenths at the tempo, a short way ahead of the audio clock', () => {
    const ctx = { currentTime: 0 };
    const clk = make(clock, ctx, { tempo: 120 });
    clk.instance.command!('play');
    for (let t = 0; t < 1; t += 0.025) {
      ctx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
    expect(clk.out[0]).toMatchObject({ port: 'reset', event: { type: 'trigger', time: 0.05 } });
    const ticks = clk.out.filter((o) => o.port === 'clock').map((o) => o.event.time);
    expect(ticks[1] - ticks[0]).toBeCloseTo(0.125);
    expect(Math.max(...ticks)).toBeLessThan(ctx.currentTime + 0.13);
    clk.instance.command!('stop');
    const count = clk.out.length;
    vi.advanceTimersByTime(500);
    expect(clk.out).toHaveLength(count);
  });
});

describe('event delivery order', () => {
  it('ranks a module that controls another above it, so it hears the clock first', () => {
    const ranks = eventRanks({
      nodes: [
        { id: 'clk', type: 'clock', params: {} },
        { id: 'arr', type: 'arranger', params: {} },
        { id: 'seq', type: 'sequencer', params: {} },
        { id: 'osc', type: 'oscillator', params: {} },
      ],
      edges: [
        { source: 'clk', sourceHandle: 'clock', target: 'arr', targetHandle: 'clock' },
        { source: 'clk', sourceHandle: 'clock', target: 'seq', targetHandle: 'clock' },
        { source: 'arr', sourceHandle: 'pattern', target: 'seq', targetHandle: 'select' },
        { source: 'seq', sourceHandle: 'notes', target: 'osc', targetHandle: 'pitch' },
      ],
    });
    expect(ranks.get('arr')!).toBeGreaterThan(ranks.get('seq')!);
    expect(ranks.get('osc')).toBe(0);
  });
});
