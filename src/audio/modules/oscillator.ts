import { modulated, PITCH_STEPS_PER_SECOND, recentSteps, steady } from '../dsp/pitch';
import type { ModuleDefinition } from '../types';
import { glide, mtof, num } from '../util';

export const WAVEFORMS = ['sine', 'triangle', 'sawtooth', 'square'] as const;

/** Notes an oscillator can sound at once. */
export const MAX_VOICES = 6;

/**
 * Which notes sound, lowest first, when `held` are down: all of them, up to
 * MAX_VOICES, keeping the lowest (the bass of a chord matters most).
 */
export function chordVoices(held: Iterable<number>): number[] {
  return [...new Set(held)].sort((a, b) => a - b).slice(0, MAX_VOICES);
}

/**
 * Paraphonic: one voice per held note, so chords sound, all through the same
 * output (and so the same filter, envelope and amp downstream, like a
 * classic paraphonic analog synth). When every note is released the voices
 * keep their last pitches; shaping the sound is the envelope's job.
 * Without notes it's a free-running oscillator at its Freq setting.
 */
export const oscillator: ModuleDefinition = {
  type: 'oscillator',
  label: 'Oscillator',
  category: 'source',
  description: 'Periodic waveform. Follows notes arriving on its pitch input, chords included (up to 6 notes). PITCH MOD: how far a cable there moves the pitch, in Hz (an envelope for a drop, an LFO for vibrato, another oscillator for FM).',
  inputs: [
    { id: 'pitch', label: 'Pitch', kind: 'note', param: 'frequency' },
    { id: 'fm', label: 'Pitch mod', kind: 'audio', modulation: true, param: 'fmAmount' },
  ],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [
    { id: 'waveform', label: 'Wave', type: 'enum', options: WAVEFORMS, default: 'sawtooth' },
    { id: 'frequency', label: 'Freq', type: 'number', min: 20, max: 20000, default: 220, scale: 'log', unit: 'Hz' },
    { id: 'detune', label: 'Detune', type: 'number', min: -1200, max: 1200, default: 0, unit: 'ct' },
    { id: 'fmAmount', label: 'Pitch mod', type: 'number', min: 0, max: 2000, default: 100, unit: 'Hz' },
    { id: 'level', label: 'Level', type: 'number', min: 0, max: 1, default: 0.5 },
  ],
  create({ ctx }, p) {
    const fm = new GainNode(ctx, { gain: num(p.fmAmount) });
    // Shared by every voice, so detune (and a cable into it) moves them together.
    const detune = new ConstantSourceNode(ctx, { offset: num(p.detune) });
    const out = new GainNode(ctx, { gain: num(p.level) });
    detune.start();

    const voices = Array.from({ length: MAX_VOICES }, (_, i) => {
      const osc = new OscillatorNode(ctx, { type: p.waveform as OscillatorType, frequency: num(p.frequency), detune: 0 });
      const gain = new GainNode(ctx, { gain: i === 0 ? 1 : 0 });
      fm.connect(osc.frequency);
      detune.connect(osc.detune);
      osc.connect(gain).connect(out);
      osc.start();
      return { osc, gain };
    });

    // What cables are doing to the pitch can only be read from the signals
    // themselves. Tapped while there's a cable, so the rest cost nothing.
    const tap = (source: AudioNode) => {
      let analyser: AnalyserNode | undefined;
      let samples = new Float32Array(0);
      return {
        follow(patched: boolean) {
          if (patched === !!analyser) return;
          if (analyser) {
            source.disconnect(analyser);
            analyser = undefined;
          } else {
            analyser = new AnalyserNode(ctx, { fftSize: 2048 });
            samples = new Float32Array(analyser.fftSize);
            source.connect(analyser);
          }
        },
        read(steps: number, skip: number, still: number) {
          if (!analyser) return Array.from({ length: steps }, () => steady(still));
          analyser.getFloatTimeDomainData(samples);
          return recentSteps(samples, ctx.sampleRate / PITCH_STEPS_PER_SECOND, steps, skip);
        },
      };
    };
    const fmTap = tap(fm);
    const detuneTap = tap(detune);

    const held = new Set<number>();
    let sounding: number[] = [];
    /** What was sounding when the notes being released at `time` started letting go. */
    let release: { time: number; notes: number[] } | null = null;
    /** Sets the sounding notes from `time`; level is scaled so chords don't jump in volume. */
    const voice = (notes: number[], time: number) => {
      sounding = notes;
      const scale = 1 / Math.sqrt(Math.max(1, notes.length));
      voices.forEach((v, i) => {
        v.osc.frequency.cancelScheduledValues(time);
        v.gain.gain.cancelScheduledValues(time);
        if (i < notes.length) v.osc.frequency.setValueAtTime(mtof(notes[i]), time);
        // A very short ramp avoids clicks when a voice joins or leaves.
        v.gain.gain.setTargetAtTime(i < notes.length ? scale : 0, time, 0.002);
      });
    };

    return {
      inputs: { fm },
      audioParams: { detune: detune.offset, level: out.gain },
      outputs: { out },
      setParam(id, value) {
        switch (id) {
          case 'waveform': for (const v of voices) v.osc.type = value as OscillatorType; break;
          case 'frequency': glide(voices[0].osc.frequency, num(value), ctx); break;
          case 'detune': glide(detune.offset, num(value), ctx); break;
          case 'fmAmount': glide(fm.gain, num(value), ctx); break;
          case 'level': glide(out.gain, num(value), ctx); break;
        }
      },
      setPatched(inputs) {
        fmTap.follow(inputs.has('fm'));
        detuneTap.follow(inputs.has('detune'));
      },
      getPitch(since) {
        // Whole steps on the audio clock, so none is read twice or missed however uneven the screen's frames.
        const now = ctx.currentTime;
        const from = since || now - 1 / PITCH_STEPS_PER_SECOND;
        const steps = Math.floor((now - from) * PITCH_STEPS_PER_SECOND + 1e-6);
        const until = from + steps / PITCH_STEPS_PER_SECOND;
        const skip = Math.max(0, Math.round((now - until) * ctx.sampleRate));
        const sounding = voices.filter((v) => v.gain.gain.value > 0.05).map((v) => v.osc.frequency.value);
        const bend = fmTap.read(steps, skip, 0);
        const cents = detuneTap.read(steps, skip, detune.offset.value);
        return { until, steps: bend.map((f, i) => sounding.map((base) => modulated(base, f, cents[i]))) };
      },
      getStatus() {
        return { values: { frequency: voices[0].osc.frequency.value } };
      },
      onEvent(port, event) {
        if (port !== 'pitch' || (event.type !== 'noteOn' && event.type !== 'noteOff')) return;
        if (event.type === 'noteOn') {
          held.add(event.note);
          release = null;
          voice(chordVoices(held), event.time);
          return;
        }
        if (!held.delete(event.note)) return;
        if (release?.time !== event.time) release = { time: event.time, notes: sounding };
        // Letting go of part of a chord drops just those notes; letting go of
        // all of it keeps the whole chord ringing through the envelope's release.
        voice(held.size > 0 ? chordVoices(held) : release.notes, event.time);
      },
      dispose() {
        for (const v of voices) {
          v.osc.stop();
          v.osc.disconnect();
          v.gain.disconnect();
        }
        detune.stop();
        detune.disconnect();
        fm.disconnect();
        out.disconnect();
      },
    };
  },
};
