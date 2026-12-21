import type { ModuleDefinition } from '../types';
import { glide, mtof, num } from '../util';

export const WAVEFORMS = ['sine', 'triangle', 'sawtooth', 'square'] as const;

export const oscillator: ModuleDefinition = {
  type: 'oscillator',
  label: 'Oscillator',
  category: 'source',
  description: 'Periodic waveform. Follows notes arriving on its pitch input.',
  inputs: [
    { id: 'pitch', label: 'Pitch', kind: 'note', param: 'frequency' },
    { id: 'fm', label: 'FM', kind: 'audio', modulation: true, param: 'fmAmount' },
  ],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [
    { id: 'waveform', label: 'Wave', type: 'enum', options: WAVEFORMS, default: 'sawtooth' },
    { id: 'frequency', label: 'Freq', type: 'number', min: 20, max: 20000, default: 220, scale: 'log', unit: 'Hz' },
    { id: 'detune', label: 'Detune', type: 'number', min: -1200, max: 1200, default: 0, unit: 'ct' },
    { id: 'fmAmount', label: 'FM amt', type: 'number', min: 0, max: 2000, default: 0, unit: 'Hz' },
    { id: 'level', label: 'Level', type: 'number', min: 0, max: 1, default: 0.5 },
  ],
  create({ ctx }, p) {
    const osc = new OscillatorNode(ctx, {
      type: p.waveform as OscillatorType,
      frequency: num(p.frequency),
      detune: num(p.detune),
    });
    const fm = new GainNode(ctx, { gain: num(p.fmAmount) });
    const out = new GainNode(ctx, { gain: num(p.level) });
    fm.connect(osc.frequency);
    osc.connect(out);
    osc.start();

    return {
      inputs: { fm },
      audioParams: { detune: osc.detune, level: out.gain },
      outputs: { out },
      setParam(id, value) {
        switch (id) {
          case 'waveform': osc.type = value as OscillatorType; break;
          case 'frequency': glide(osc.frequency, num(value), ctx); break;
          case 'detune': glide(osc.detune, num(value), ctx); break;
          case 'fmAmount': glide(fm.gain, num(value), ctx); break;
          case 'level': glide(out.gain, num(value), ctx); break;
        }
      },
      getStatus() {
        return { values: { frequency: osc.frequency.value } };
      },
      onEvent(port, event) {
        if (port === 'pitch' && event.type === 'noteOn') {
          osc.frequency.cancelScheduledValues(event.time);
          osc.frequency.setValueAtTime(mtof(event.note), event.time);
        }
      },
      dispose() {
        osc.stop();
        osc.disconnect();
        fm.disconnect();
        out.disconnect();
      },
    };
  },
};
