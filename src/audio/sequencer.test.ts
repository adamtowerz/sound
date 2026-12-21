import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventRanks } from './graph';
import { arranger } from './modules/arranger';
import { clock } from './modules/clock';
import { rate } from './modules/rate';
import { valve } from './modules/valve';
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

  it('plays a chord’s notes together: every note-on before any note-off', () => {
    const seq = make(sequencer, ctx, { pattern: '0+4+7' });
    tick(seq.instance, 0);
    expect(seq.notes().map((e) => e.type)).toEqual(['noteOn', 'noteOn', 'noteOn', 'noteOff', 'noteOff', 'noteOff']);
  });

  it('starts over on a reset, on CLK or RESET, and fires END each time the loop comes round', () => {
    const seq = make(sequencer, ctx, { pattern: '0,2' });
    for (let i = 0; i < STEPS + 1; i++) tick(seq.instance, i * 0.1);
    const ends = seq.out.filter((o) => o.port === 'end');
    expect(ends.map((o) => o.event.time)).toEqual([STEPS * 0.1]);
    tick(seq.instance, 0, 'reset');
    tick(seq.instance, 5);
    expect(ons(seq.notes()).at(-1)!.note).toBe(48);
    expect(seq.out.filter((o) => o.port === 'end')).toHaveLength(1);
    // A reset arriving with the ticks on CLK does the same, and isn't itself a step.
    tick(seq.instance, 5.1);
    seq.instance.onEvent!('clock', { type: 'reset', time: 5.2 });
    tick(seq.instance, 5.2);
    expect(ons(seq.notes()).slice(-2).map((e) => e.note)).toEqual([50, 48]);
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
  /** Plays `n` bars of 16 CLK ticks, 0.1 s apart. */
  const bars = (m: ModuleInstance, n: number) => {
    for (let i = 0; i < 16 * n; i++) tick(m, i * 0.1);
  };
  /** Which outputs the ticks went to, one entry per bar. */
  const lanesPerBar = (out: { port: string; event: ModuleEvent }[], n: number) =>
    Array.from({ length: n }, (_, bar) => {
      const ticks = out.filter((o) => o.event.type === 'trigger' && Math.floor(Math.round(o.event.time * 10) / 16) === bar);
      return [...new Set(ticks.map((o) => o.port))].join('') || '-';
    }).join(' ');

  it('passes its clock to every lane in the current step: one, several, or none', () => {
    const arr = make(arranger, ctx, { sequence: '0,0+1,,3', length: 4 });
    bars(arr.instance, 6);
    expect(lanesPerBar(arr.out, 6)).toBe('a ab - d a ab');
    // Every tick of a step reaches its lanes, not just the first.
    expect(arr.out.filter((o) => o.port === 'a' && o.event.type === 'trigger')).toHaveLength(16 * 4);
  });

  it('makes each step STEP LENGTH ticks long, and loops at LENGTH', () => {
    const arr = make(arranger, ctx, { sequence: '0,1', length: 3, stepLength: 4 });
    for (let i = 0; i < 12; i++) tick(arr.instance, i);
    expect(arr.out.filter((o) => o.event.type === 'trigger').map((o) => o.port).join('')).toBe('aaaabbbb');
  });

  it('starts over on a reset with the ticks, and passes it down every lane', () => {
    const arr = make(arranger, ctx, { sequence: '1,0', length: 2, entry: 'resume' });
    bars(arr.instance, 2);
    arr.out.length = 0;
    arr.instance.onEvent!('clock', { type: 'reset', time: 5 });
    tick(arr.instance, 5);
    expect(arr.out.map((o) => `${o.port}:${o.event.type}`)).toEqual(['a:reset', 'b:reset', 'c:reset', 'd:reset', 'b:trigger']);
  });

  it('on switch, restarts a sequencer coming back in, or lets it resume', () => {
    const resets = (entry: string) => {
      const arr = make(arranger, ctx, { sequence: '0,1,1,0', length: 4, entry });
      bars(arr.instance, 4);
      return arr.out.filter((o) => o.event.type === 'reset').map((o) => `${o.port}@${Math.round(o.event.time * 10) / 16}`);
    };
    // A lane gets a reset each time it comes back in, not while it stays in.
    expect(resets('restart')).toEqual(['a@0', 'b@1', 'a@3']);
    expect(resets('resume')).toEqual([]);
  });

  it('drives sequencers patched to its lanes, one at a time or together', () => {
    const seqA = make(sequencer, ctx, { pattern: '0' });
    const seqB = make(sequencer, ctx, { pattern: '7' });
    const lanes: Record<string, ModuleInstance> = { a: seqA.instance, b: seqB.instance };
    const arr = arranger.create(
      { ctx: ctx as AudioContext, destination: null!, emit: (port, event) => lanes[port]?.onEvent!('clock', event) },
      { ...defaultParams(arranger), sequence: '0,0+1', length: 2 },
    );
    bars(arr, 4);
    // A plays every bar; B joins it on bars 2 and 4, starting its own pattern from the top.
    expect(ons(seqA.notes()).map((e) => Math.round(e.time * 10))).toEqual([0, 16, 32, 48]);
    expect(ons(seqB.notes()).map((e) => Math.round(e.time * 10))).toEqual([16, 48]);
  });
});

describe('valve', () => {
  const ctx = { currentTime: 0 };
  const gate = (m: ModuleInstance, on: boolean, time: number) =>
    m.onEvent!('open', on ? { type: 'noteOn', note: 60, velocity: 1, time } : { type: 'noteOff', note: 60, time });
  const passed = (out: { event: ModuleEvent }[]) => out.filter((o) => o.event.type === 'trigger').map((o) => o.event.time);

  it('is open with nothing patched into OPEN', () => {
    const v = make(valve, ctx);
    for (let i = 0; i < 3; i++) tick(v.instance, i);
    expect(passed(v.out)).toEqual([0, 1, 2]);
  });

  it('passes ticks only while OPEN is held, judged at each tick’s own time', () => {
    const v = make(valve, ctx, { entry: 'resume' });
    v.instance.setPatched!(new Set(['clock', 'open']));
    // Gates arrive ahead of time, like everything else: open at 2, closed at 5.
    gate(v.instance, true, 2);
    gate(v.instance, false, 5);
    for (let i = 0; i < 7; i++) tick(v.instance, i);
    expect(passed(v.out)).toEqual([2, 3, 4]);
  });

  it('always lets resets through, and on RESTART sends one when it opens', () => {
    const v = make(valve, ctx);
    v.instance.setPatched!(new Set(['clock', 'open']));
    v.instance.onEvent!('clock', { type: 'reset', time: 0 });
    gate(v.instance, true, 1);
    for (let i = 0; i < 3; i++) tick(v.instance, i);
    expect(v.out.map((o) => `${o.event.type}@${o.event.time}`)).toEqual(['reset@0', 'reset@1', 'trigger@1', 'trigger@2']);
  });
});

describe('rate', () => {
  const ctx = { currentTime: 0 };
  /** Output tick times, in input ticks (input ticks are sixteenths at 120 bpm, 0.125 s apart). */
  const run = (params: Record<string, number>, inputs = 16) => {
    const r = make(rate, ctx, params);
    for (let i = 0; i < inputs; i++) tick(r.instance, i * 0.125);
    return r.out.filter((o) => o.event.type === 'trigger').map((o) => Math.round(o.event.time * 800) / 100);
  };

  it('passes ticks through at 1:1', () => {
    expect(run({}, 4)).toEqual([0, 1, 2, 3]);
  });

  it('divides', () => {
    expect(run({ div: 4 })).toEqual([0, 4, 8, 12]);
  });

  it('multiplies, placing extra ticks by the measured input spacing', () => {
    expect(run({ mult: 2 }, 3)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
  });

  it('takes any ratio: 3:2 is a triplet feel', () => {
    expect(run({ mult: 3, div: 2 }, 4).map((t) => Math.round(t * 100) / 100)).toEqual([0, 0.67, 1.33, 2, 2.67, 3.33]);
  });

  it('swings every second output tick', () => {
    expect(run({ div: 2, swing: 0.5 }, 8)).toEqual([0, 3, 4, 7]);
  });

  it('shifts which input tick a division lands on', () => {
    expect(run({ div: 4, shift: 1 })).toEqual([1, 5, 9, 13]);
  });

  it('passes resets through and lines the output back up', () => {
    const r = make(rate, ctx, { div: 4 });
    for (let i = 0; i < 6; i++) tick(r.instance, i * 0.1);
    r.instance.onEvent!('clock', { type: 'reset', time: 0.6 });
    for (let i = 6; i < 10; i++) tick(r.instance, i * 0.1);
    expect(r.out.map((o) => `${o.event.type}@${Math.round(o.event.time * 10)}`)).toEqual(['trigger@0', 'trigger@4', 'reset@6', 'trigger@6']);
  });

  it('carries on in step when the ratio changes', () => {
    const r = make(rate, ctx, { div: 4 });
    for (let i = 0; i < 6; i++) tick(r.instance, i * 0.1);
    r.instance.setParam('div', 2);
    for (let i = 6; i < 10; i++) tick(r.instance, i * 0.1);
    expect(r.out.map((o) => Math.round(o.event.time * 10))).toEqual([0, 4, 6, 8]);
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
    // The reset rides on CLK, just before the first tick (and goes out on RESET too).
    expect(clk.out.slice(0, 3).map((o) => `${o.port}:${o.event.type}@${o.event.time}`)).toEqual(['clock:reset@0.05', 'reset:reset@0.05', 'clock:trigger@0.05']);
    const ticks = clk.out.filter((o) => o.port === 'clock' && o.event.type === 'trigger').map((o) => o.event.time);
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
        { source: 'arr', sourceHandle: 'a', target: 'seq', targetHandle: 'clock' },
        { source: 'seq', sourceHandle: 'notes', target: 'osc', targetHandle: 'pitch' },
      ],
    });
    expect(ranks.get('clk')!).toBeGreaterThan(ranks.get('arr')!);
    expect(ranks.get('arr')!).toBeGreaterThan(ranks.get('seq')!);
    expect(ranks.get('osc')).toBe(0);
  });
});
