import { MAX_LOOKAHEAD } from '../dsp/limiter';
import type { ModuleDefinition } from '../types';
import { glide, num } from '../util';

/**
 * Nothing gets out louder than CEILING. It hears peaks LOOK-AHEAD early (and
 * runs that much late), so it can ease down before they arrive, then comes
 * back up over RELEASE. To push a mix louder, turn it up with an Amp before it.
 */
export const limiter: ModuleDefinition = {
  type: 'limiter',
  label: 'Limiter',
  category: 'processor',
  description: 'Lets nothing out above the ceiling. Turn a signal up with an Amp before it to make it louder. GR: how far it’s turning down, as a 0–1 signal.',
  inputs: [{ id: 'in', label: 'In', kind: 'audio' }],
  outputs: [
    { id: 'out', label: 'Out', kind: 'audio' },
    { id: 'gr', label: 'GR', kind: 'audio' },
  ],
  params: [
    { id: 'ceiling', label: 'Ceiling', type: 'number', min: -24, max: 0, default: -1, unit: 'dB' },
    { id: 'release', label: 'Release', type: 'number', min: 0.005, max: 1, default: 0.1, scale: 'log', unit: 's' },
    { id: 'lookahead', label: 'Look-ahead', type: 'number', min: 0, max: MAX_LOOKAHEAD, default: 0.005, unit: 's' },
  ],
  bypass: { out: 'in' },
  create({ ctx }, p) {
    const node = new AudioWorkletNode(ctx, 'limiter', {
      numberOfOutputs: 2,
      outputChannelCount: [2, 1],
      channelCount: 2,
      channelCountMode: 'explicit',
    });
    const param = (id: string) => node.parameters.get(id)!;
    for (const id of ['ceiling', 'release', 'lookahead']) param(id).value = num(p[id]);
    // Output 1 (gain reduction) needs a node of its own to be an output.
    const gr = new GainNode(ctx);
    node.connect(gr, 1, 0);

    let meter: Record<string, number> | undefined;
    node.port.onmessage = (e: MessageEvent<Record<string, number>>) => (meter = e.data);

    return {
      inputs: { in: node },
      outputs: { out: node, gr },
      audioParams: { ceiling: param('ceiling'), release: param('release'), lookahead: param('lookahead') },
      setParam(id, value) {
        if (id === 'ceiling') glide(param(id), num(value), ctx);
        else if (id === 'release' || id === 'lookahead') param(id).setValueAtTime(num(value), ctx.currentTime);
      },
      getStatus() {
        return { values: meter };
      },
      dispose() {
        node.port.postMessage('stop');
        node.disconnect();
        gr.disconnect();
      },
    };
  },
};
