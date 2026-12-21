import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sequencer } from './modules/sequencer';
import { formatPattern, parsePattern, STEPS, toggleNote } from './pattern';
import type { NoteEvent } from './types';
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

describe('sequencer scheduling', () => {
  const ctx = { currentTime: 0 };
  let events: NoteEvent[];
  const create = (params: Record<string, number | string> = {}) =>
    sequencer.create(
      { ctx: ctx as AudioContext, destination: null!, emit: (_port, e) => events.push(e) },
      { ...defaultParams(sequencer), ...params },
    );

  beforeEach(() => {
    vi.useFakeTimers();
    ctx.currentTime = 0;
    events = [];
  });
  afterEach(() => vi.useRealTimers());

  /** Advances both the audio clock and the timers the scheduler runs on. */
  const advance = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.025) {
      ctx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
  };

  it('plays sixteenth notes at the tempo, with gate-length notes', () => {
    const seq = create({ pattern: '0,2,4,5', tempo: 120, gate: 0.5, octave: '3' });
    seq.command!('play');
    advance(0.5);
    const ons = events.filter((e) => e.type === 'noteOn');
    // 120 bpm sixteenths are 0.125 s apart; the first starts 50 ms after play.
    expect(ons.slice(0, 4).map((e) => e.note)).toEqual([48, 50, 52, 53]);
    expect(ons[1].time - ons[0].time).toBeCloseTo(0.125);
    const firstOff = events.find((e) => e.type === 'noteOff')!;
    expect(firstOff.time - ons[0].time).toBeCloseTo(0.0625);
  });

  it('plays a chord’s notes together: every note-on before any note-off', () => {
    const seq = create({ pattern: '0+4+7', tempo: 120, gate: 0.5, octave: '3' });
    seq.command!('play');
    advance(0.05);
    expect(events.map((e) => e.type)).toEqual(['noteOn', 'noteOn', 'noteOn', 'noteOff', 'noteOff', 'noteOff']);
    expect(events.slice(0, 3).map((e) => e.note)).toEqual([48, 52, 55]);
    expect(new Set(events.slice(0, 3).map((e) => e.time)).size).toBe(1);
    expect(new Set(events.slice(3).map((e) => e.time)).size).toBe(1);
  });

  it('only schedules a short way ahead of the audio clock', () => {
    const seq = create({ pattern: '0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0' });
    seq.command!('play');
    advance(0.3);
    const latest = Math.max(...events.map((e) => e.time));
    expect(latest).toBeLessThan(ctx.currentTime + 0.3);
  });

  it('loops, reports the playing step, and stops', () => {
    const seq = create({ pattern: '0', tempo: 240 });
    seq.command!('play');
    advance(1.1); // 16 steps at 240 bpm take 1 s
    expect(events.filter((e) => e.type === 'noteOn')).toHaveLength(2);
    expect(seq.getStatus!()).toMatchObject({ playing: true });
    expect(seq.getStatus!().step).toBeTypeOf('number');
    seq.command!('stop');
    const count = events.length;
    advance(1);
    expect(events).toHaveLength(count);
    expect(seq.getStatus!()).toEqual({ playing: false, step: undefined });
  });
});
