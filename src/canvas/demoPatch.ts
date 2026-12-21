import { createShapeId, type Editor } from 'tldraw';
import { getModule } from '../audio/modules';
import type { ParamValues } from '../audio/types';
import { defaultParams } from '../audio/util';
import { getNextWireIndex } from './keepWiresAtBottom';
import { bindWire } from './WireBindingUtil';

/**
 * A small paraphonic synth playing a little song, so a first visit makes sound
 * straight away (press play on the Clock): an Arranger routes the Clock's
 * ticks to the Sequencers chosen for each bar (a Rate at ÷16 steps it once a
 * bar), so the song goes verse, verse, turn, turn …
 */
export function createDemoPatch(editor: Editor) {
  const ids: Record<string, ReturnType<typeof createShapeId>> = {};
  const module = (name: string, type: string, x: number, y: number, params: ParamValues = {}) => {
    ids[name] = createShapeId(name);
    editor.createShape({
      id: ids[name],
      type: 'module',
      x,
      y,
      props: { moduleType: type, params: { ...defaultParams(getModule(type)!), ...params } },
    });
  };
  const wire = (from: string, fromPort: string, to: string, toPort: string) => {
    const id = createShapeId();
    editor.createShape({ id, type: 'wire', index: getNextWireIndex(editor) });
    bindWire(editor, id, ids[from], { portId: fromPort, terminal: 'start' });
    bindWire(editor, id, ids[to], { portId: toPort, terminal: 'end' });
  };

  editor.run(() => {
    module('clock', 'clock', -2420, -260);
    module('bars', 'rate', -2020, 20, { div: 16 });
    module('arr', 'arranger', -1640, -300);
    module('verse', 'sequencer', -1020, -560);
    module('turn', 'sequencer', -1020, -200, { pattern: '3+7+10,,10,,12,10,7,,0+3+7,,7,,3,5,7,' });
    module('keys', 'keys', -400, 380);
    module('lfo', 'lfo', -350, 150, { rate: 0.5, depth: 0.6 });
    module('osc', 'oscillator', 0, -200);
    module('env', 'envelope', 0, 120);
    module('filter', 'filter', 380, -200, { cutoff: 900, resonance: 6, modDepth: 600 });
    module('amp', 'amp', 760, -120, { level: 0 });
    module('out', 'output', 1120, -120);

    // One cable carries the Clock's ticks and its reset; the Arranger routes both on.
    wire('clock', 'clock', 'arr', 'clock');
    // A Rate at ÷16 turns sixteenths into bars, so the song moves on a bar at a time.
    wire('clock', 'clock', 'bars', 'clock');
    wire('bars', 'out', 'arr', 'step');
    wire('arr', 'a', 'verse', 'clock');
    wire('arr', 'b', 'turn', 'clock');
    for (const seq of ['verse', 'turn']) {
      wire(seq, 'notes', 'osc', 'pitch');
      wire(seq, 'notes', 'env', 'gate');
    }
    wire('keys', 'notes', 'osc', 'pitch');
    wire('keys', 'notes', 'env', 'gate');
    wire('osc', 'out', 'filter', 'in');
    wire('lfo', 'out', 'filter', 'cutoff');
    wire('filter', 'out', 'amp', 'in');
    wire('env', 'out', 'amp', 'cv');
    wire('amp', 'out', 'out', 'in');
  });
}
