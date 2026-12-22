import { describe, expect, it } from 'vitest';
import { chordVoices, MAX_VOICES, oscillator } from './modules/oscillator';
import type { NoteEvent } from './types';
import { defaultParams, mtof } from './util';

describe('chord voices', () => {
  it('sounds every held note, lowest first, up to the voice limit', () => {
    expect(chordVoices([67, 60, 64, 60])).toEqual([60, 64, 67]);
    expect(chordVoices([1, 2, 3, 4, 5, 6, 7, 8])).toHaveLength(MAX_VOICES);
    expect(chordVoices([8, 7, 6, 5, 4, 3, 2, 1])[0]).toBe(1);
  });
});

/** Just enough of Web Audio to watch what the oscillator schedules. */
class FakeParam {
  events: { time: number; value: number }[] = [];
  constructor(public value = 0) {}
  setValueAtTime(value: number, time: number) {
    this.events.push({ time, value });
  }
  setTargetAtTime(value: number, time: number) {
    this.events.push({ time, value });
  }
  cancelScheduledValues(time: number) {
    this.events = this.events.filter((e) => e.time < time);
  }
  /** The value the last event at or before `time` heads for. */
  at(time: number) {
    return this.events.filter((e) => e.time <= time).at(-1)?.value ?? this.value;
  }
}
class FakeNode {
  connect(target: unknown) {
    return target;
  }
  disconnect() {}
  start() {}
  stop() {}
}
/** Every oscillator and gain the module creates, in order. */
const oscillators: FakeOscillator[] = [];
const gains: FakeParam[] = [];
class FakeOscillator extends FakeNode {
  frequency: FakeParam;
  detune = new FakeParam();
  constructor(_: unknown, o: { frequency: number }) {
    super();
    this.frequency = new FakeParam(o.frequency);
    oscillators.push(this);
  }
}
class FakeGain extends FakeNode {
  gain: FakeParam;
  constructor(_: unknown, o: { gain?: number } = {}) {
    super();
    this.gain = new FakeParam(o.gain ?? 1);
    gains.push(this.gain);
  }
}
class FakeConstant extends FakeNode {
  offset = new FakeParam();
}

describe('paraphonic oscillator', () => {
  it('sounds a chord, drops a released note, and rings the whole chord through its release', () => {
    Object.assign(globalThis, { OscillatorNode: FakeOscillator, GainNode: FakeGain, ConstantSourceNode: FakeConstant });
    const osc = oscillator.create({ ctx: { currentTime: 0 } as AudioContext, destination: null!, emit: () => {} }, defaultParams(oscillator));
    const send = (e: NoteEvent) => osc.onEvent!('pitch', e);
    // The FM and output gains come first; then one gain per voice.
    const voiceGains = gains.slice(2);
    /** Frequencies of the voices sounding at `time`. */
    const sounding = (time: number) =>
      oscillators.filter((_, i) => voiceGains[i].at(time) > 0).map((o) => Math.round(o.frequency.at(time)));
    const hz = (notes: number[]) => notes.map((n) => Math.round(mtof(n)));

    for (const note of [60, 64, 67]) send({ type: 'noteOn', note, velocity: 1, time: 1 });
    expect(sounding(1)).toEqual(hz([60, 64, 67]));

    send({ type: 'noteOff', note: 64, time: 1.5 });
    expect(sounding(1.5)).toEqual(hz([60, 67]));

    for (const note of [60, 67]) send({ type: 'noteOff', note, time: 2 });
    expect(sounding(2)).toEqual(hz([60, 67]));

    send({ type: 'noteOn', note: 72, velocity: 1, time: 3 });
    expect(sounding(3)).toEqual(hz([72]));
  });
});
