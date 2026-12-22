import type { ModuleDefinition } from '../types';
import { glide, num } from '../util';

export const delay: ModuleDefinition = {
  type: 'delay',
  label: 'Delay',
  category: 'processor',
  description: 'Feedback delay with dry/wet mix.',
  inputs: [{ id: 'in', label: 'In', kind: 'audio' }],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [
    { id: 'time', label: 'Time', type: 'number', min: 0.01, max: 2, default: 0.3, scale: 'log', unit: 's' },
    { id: 'feedback', label: 'Feedback', type: 'number', min: 0, max: 0.95, default: 0.35 },
    { id: 'mix', label: 'Mix', type: 'number', min: 0, max: 1, default: 0.3 },
  ],
  bypass: { out: 'in' },
  create({ ctx }, p) {
    const input = new GainNode(ctx);
    const out = new GainNode(ctx);
    const dry = new GainNode(ctx, { gain: 1 - num(p.mix) });
    const wet = new GainNode(ctx, { gain: num(p.mix) });
    const line = new DelayNode(ctx, { maxDelayTime: 2, delayTime: num(p.time) });
    const feedback = new GainNode(ctx, { gain: num(p.feedback) });

    input.connect(dry).connect(out);
    input.connect(line).connect(wet).connect(out);
    line.connect(feedback).connect(line);

    return {
      inputs: { in: input },
      audioParams: { time: line.delayTime, feedback: feedback.gain },
      outputs: { out },
      setParam(id, value) {
        const v = num(value);
        switch (id) {
          case 'time': glide(line.delayTime, v, ctx, 0.05); break;
          case 'feedback': glide(feedback.gain, v, ctx); break;
          case 'mix':
            glide(dry.gain, 1 - v, ctx);
            glide(wet.gain, v, ctx);
            break;
        }
      },
      dispose() {
        for (const n of [input, out, dry, wet, line, feedback]) n.disconnect();
      },
    };
  },
};
