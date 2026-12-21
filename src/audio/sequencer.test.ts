import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventRanks } from './graph';
import { arranger } from './modules/arranger';
import { clock } from './modules/clock';
import { sequencer } from './modules/sequencer';
import { formatPattern, parsePattern, STEPS, toggleNote } from './pattern';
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


  it('waits where it is while no ticks arrive, and carries on from there', () => {
    const seq = make(sequencer, ctx, { pattern: '0,2,4,5' });
    tick(seq.instance, 0);
    tick(seq.instance, 0.125);
    tick(seq.instance, 10); // ticks went elsewhere for a while
    expect(ons(seq.notes()).map((e) => e.note)).toEqual([48, 50, 52]);
  });
});

describe('arranger', () => {
  const ctx = { currentTime: 0 };
  /** Which output each clock tick went to, one letter per bar of 16 ticks. */
  const lanesPerBar = (out: { port: string; event: ModuleEvent }[], bars: number) =>
    Array.from({ length: bars }, (_, bar) => {
      const ports = new Set(out.filter((o) => Math.floor(Math.round(o.event.time * 10) / 16) === bar).map((o) => o.port));
      return [...ports].join('') || '-';
    }).join(' ');

  it('routes each bar’s ticks to every lane in its step: one, several, or none', () => {
    const arr = make(arranger, ctx, { sequence: '0,0+1,,3', length: 4, div: '16' });
    for (let i = 0; i < 16 * 6; i++) tick(arr.instance, i * 0.1);
    expect(lanesPerBar(arr.out, 6)).toBe('a ab - d a ab');
    expect(arr.out.every((o) => o.event.type === 'trigger')).toBe(true);
  });

  it('loops at LENGTH, so trailing silent bars are part of the song', () => {
    const arr = make(arranger, ctx, { sequence: '0', length: 3, div: '16' });
    for (let i = 0; i < 16 * 6; i++) tick(arr.instance, i * 0.1);
    expect(lanesPerBar(arr.out, 6)).toBe('a - - a - -');
  });

  it('stops routing on reset until the next bar starts', () => {
    const arr = make(arranger, ctx, { sequence: '1,1', length: 2, div: '4' });
    for (let i = 0; i < 3; i++) tick(arr.instance, i * 0.1);
    tick(arr.instance, 0.3, 'reset');
    tick(arr.instance, 0.4);
    expect(arr.out.map((o) => o.port)).toEqual(['b', 'b', 'b', 'b']);
    expect(arr.out[3].event.time).toBeCloseTo(0.4); // the reset made 0.4 a new bar 1
  });

  it('drives sequencers patched to its lanes, one at a time or together', () => {
    const seqA = make(sequencer, ctx, { pattern: '0' });
    const seqB = make(sequencer, ctx, { pattern: '7' });
    const arr = arranger.create(
      { ctx: ctx as AudioContext, destination: null!, emit: (port, event) => (port === 'a' ? seqA : seqB).instance.onEvent!('clock', event) },
      { ...defaultParams(arranger), sequence: '0,0+1', length: 2, div: '16' },
    );
    for (let i = 0; i < 16 * 4; i++) tick(arr, i * 0.1);
    // A plays every bar; B joins it on bars 2 and 4, starting its own pattern from the top.
    expect(ons(seqA.notes()).map((e) => Math.round(e.time * 10))).toEqual([0, 16, 32, 48]);
    expect(ons(seqB.notes()).map((e) => Math.round(e.time * 10))).toEqual([16, 48]);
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
  it('ranks a module that drives another above it, so it hears an event first', () => {
    const ranks = eventRanks({
      nodes: [
        { id: 'clk', type: 'clock', params: {} },
        { id: 'arr', type: 'arranger', params: {} },
        { id: 'seq', type: 'sequencer', params: {} },
        { id: 'osc', type: 'oscillator', params: {} },
      ],
      edges: [
        { source: 'clk', sourceHandle: 'clock', target: 'arr', targetHandle: 'clock' },
        { source: 'clk', sourceHandle: 'reset', target: 'seq', targetHandle: 'reset' },
        { source: 'arr', sourceHandle: 'a', target: 'seq', targetHandle: 'clock' },
        { source: 'seq', sourceHandle: 'notes', target: 'osc', targetHandle: 'pitch' },
      ],
    });
    expect(ranks.get('arr')!).toBeGreaterThan(ranks.get('seq')!);
    expect(ranks.get('clk')!).toBeGreaterThan(ranks.get('arr')!);
    expect(ranks.get('osc')).toBe(0);
  });
});
