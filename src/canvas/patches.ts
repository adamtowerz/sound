import { createShapeId, type Editor, type TLShapeId } from 'tldraw';
import { getModule } from '../audio/modules';
import type { ParamValues } from '../audio/types';
import { defaultParams } from '../audio/util';
import type { ClipAxis } from './cable';
import { createClip } from './clips';
import { getNextWireIndex } from './keepWiresAtBottom';
import { bindWire } from './WireBindingUtil';

interface Builder {
  module(name: string, type: string, x: number, y: number, params?: ParamValues): void;
  wire(from: string, fromPort: string, to: string, toPort: string): void;
  /** Clips wires together, each given as [from, to, toPort]. */
  clip(x: number, y: number, axis: ClipAxis, wires: [string, string, string][], label?: string): void;
}

/** A ready-made patch, built from the same modules and wires you'd place by hand. */
export interface Patch {
  id: string;
  label: string;
  description: string;
  build(b: Builder): void;
}

/**
 * A small paraphonic synth playing a little song: an Arranger routes the
 * Clock's ticks to the Sequencers chosen for each bar, so the song goes verse,
 * verse, turn, turn …
 */
const firstSong: Patch = {
  id: 'first-song',
  label: 'First song',
  description: 'A small synth playing two sequences, arranged into a song.',
  build({ module, wire }) {
    module('clock', 'clock', -2020, -260);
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

    // One cable carries the Clock's ticks and its reset; the Arranger passes them
    // on to the sequencers its song picks, a bar (16 ticks) at a time.
    wire('clock', 'clock', 'arr', 'clock');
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
  },
};

/**
 * Wide saw chords over a kick that ducks them, with a simple pentatonic lead
 * and a lot of reverb. Lanes: A chords and bass, B kick, C lead, D hat; each
 * step of the song is four bars, one pass of the chords.
 */
const supersawSong: Patch = {
  id: 'supersaw-song',
  label: 'Supersaw song',
  description: 'Thick saw chords pumping around a kick, with bass, a lead and a hat, in a big reverb. 128 bpm.',
  build({ module, wire, clip }) {
    module('clock', 'clock', 0, 760, { tempo: 128 });
    module('arr', 'arranger', 330, 760, { sequence: '0,0+2,0+1+2+3,0+1+2+3,0+2,0+1+3,0+1+2+3,0+1+2+3', stepLength: 64 });

    // Chords and bass move a beat per step, so 16 steps last four bars.
    module('chordRate', 'rate', 880, 0, { div: 4 });
    module('chords', 'sequencer', 1210, 0, { pattern: '0:4+5:4+7:4+9:4,,,,2:4+7:4+11:4,,,,0:4+4:4+7:4+9:4,,,,2:4+4:4+7:4+11:4,,,', gate: 1, octave: '3' });
    module('bass', 'sequencer', 1210, 300, { pattern: '5:4,,,,7:4,,,,9:4,,,,4:4,,,', gate: 1, octave: '2' });

    // Four saws a few cents apart: the beating between them is the thickness.
    [-12, 0, 12, 1200].forEach((detune, i) => {
      const saw = `saw${i + 1}`;
      module(saw, 'oscillator', 1760 + (i % 2) * 300, -340 + Math.floor(i / 2) * 340, { detune, level: 0.2 });
      wire('chords', 'notes', saw, 'pitch');
      wire(saw, 'out', 'chordFilter', 'in');
    });
    clip(2570, -51, 'horizontal', [1, 2, 3, 4].map((n) => [`saw${n}`, 'chordFilter', 'in']), 'Supersaw');
    module('chordEnv', 'envelope', 2360, 240, { attack: 0.02, decay: 0.4, sustain: 0.8, release: 0.6 });
    module('sweep', 'lfo', 2360, 20, { rate: 0.03, depth: 0.4 });
    module('chordFilter', 'filter', 2690, -100, { cutoff: 1500, resonance: 1, modDepth: 2000 });
    module('chordAmp', 'amp', 3020, 0, { level: 0 });
    module('bassOsc', 'oscillator', 2060, 360, { waveform: 'triangle', level: 0.3 });
    module('bassAmp', 'amp', 2690, 240, { level: 0 });
    module('pump', 'compressor', 3350, 0, { threshold: -24, ratio: 5, attack: 0.002, release: 0.12 });

    module('kick', 'sequencer', 1210, 740, { pattern: '9,,,,9,,,,9,,,,9,,,', octave: '1' });
    module('kickDrop', 'envelope', 1760, 700, { attack: 0.001, decay: 0.06, sustain: 0, release: 0.05 });
    module('kickOsc', 'oscillator', 2060, 700, { waveform: 'sine', fmAmount: 200, level: 0.6 });
    module('kickEnv', 'envelope', 2360, 700, { attack: 0.001, decay: 0.25, sustain: 0, release: 0.1 });
    module('kickAmp', 'amp', 2690, 700, { level: 0 });

    // The lead moves in eighths: a two-bar phrase, heard against two different chords.
    module('leadRate', 'rate', 880, 1080, { div: 2 });
    module('lead', 'sequencer', 1210, 1060, { pattern: '4,7,12:2,,9:2,,7,4,2:2,,4,7:4,,,,', gate: 0.8, octave: '5' });
    module('leadOsc', 'oscillator', 1760, 1060, { waveform: 'triangle', level: 0.3 });
    module('leadEnv', 'envelope', 2060, 1060, { attack: 0.005, decay: 0.3, sustain: 0.5, release: 0.3 });
    module('leadAmp', 'amp', 2360, 1060, { level: 0 });
    // A dotted eighth at 128 bpm, so the echoes fall between the notes.
    module('echo', 'delay', 2690, 1060, { time: 0.3516, feedback: 0.4, mix: 0.3 });

    module('hat', 'sequencer', 1210, 1400, { pattern: ',,0,,,,0,,,,0,,,,0,', gate: 0.3 });
    module('hatNoise', 'noise', 1760, 1420, { level: 0.25 });
    module('hatFilter', 'filter', 2060, 1420, { mode: 'highpass', cutoff: 8000 });
    module('hatEnv', 'envelope', 2360, 1420, { attack: 0.001, decay: 0.05, sustain: 0, release: 0.03 });
    module('hatAmp', 'amp', 2690, 1420, { level: 0 });

    module('space', 'reverb', 3680, 0, { size: 1.4, decay: 3.5, damping: 7000, mix: 0.5 });
    module('out', 'output', 4010, 400);

    wire('clock', 'clock', 'arr', 'clock');
    wire('arr', 'a', 'chordRate', 'clock');
    wire('arr', 'b', 'kick', 'clock');
    wire('arr', 'c', 'leadRate', 'clock');
    wire('arr', 'd', 'hat', 'clock');

    wire('chordRate', 'out', 'chords', 'clock');
    wire('chordRate', 'out', 'bass', 'clock');
    wire('chords', 'notes', 'chordEnv', 'gate');
    wire('bass', 'notes', 'bassOsc', 'pitch');
    wire('chordEnv', 'out', 'chordFilter', 'cutoff');
    wire('sweep', 'out', 'chordFilter', 'cutoff');
    wire('chordFilter', 'out', 'chordAmp', 'in');
    wire('chordEnv', 'out', 'chordAmp', 'cv');
    // The bass changes with the chords, so it can share their envelope.
    wire('bassOsc', 'out', 'bassAmp', 'in');
    wire('chordEnv', 'out', 'bassAmp', 'cv');
    wire('chordAmp', 'out', 'pump', 'in');
    wire('bassAmp', 'out', 'pump', 'in');
    wire('kickAmp', 'out', 'pump', 'side');
    wire('pump', 'out', 'space', 'in');
    wire('space', 'out', 'out', 'in');

    wire('kick', 'notes', 'kickOsc', 'pitch');
    wire('kick', 'notes', 'kickDrop', 'gate');
    wire('kick', 'notes', 'kickEnv', 'gate');
    wire('kickDrop', 'out', 'kickOsc', 'fm');
    wire('kickOsc', 'out', 'kickAmp', 'in');
    wire('kickEnv', 'out', 'kickAmp', 'cv');
    wire('kickAmp', 'out', 'out', 'in');

    wire('leadRate', 'out', 'lead', 'clock');
    wire('lead', 'notes', 'leadOsc', 'pitch');
    wire('lead', 'notes', 'leadEnv', 'gate');
    wire('leadOsc', 'out', 'leadAmp', 'in');
    wire('leadEnv', 'out', 'leadAmp', 'cv');
    wire('leadAmp', 'out', 'echo', 'in');
    wire('echo', 'out', 'space', 'in');

    wire('hat', 'notes', 'hatEnv', 'gate');
    wire('hatNoise', 'out', 'hatFilter', 'in');
    wire('hatFilter', 'out', 'hatAmp', 'in');
    wire('hatEnv', 'out', 'hatAmp', 'cv');
    wire('hatAmp', 'out', 'out', 'in');
  },
};

/**
 * A Crossover with a Compressor and an Amp (its makeup gain) on each band, put
 * back together into a Limiter. A part to patch into something: sound goes in
 * at the Crossover and comes out of the Limiter.
 */
const multiband: Patch = {
  id: 'multiband',
  label: 'Multiband compressor',
  description: 'Three bands, each with its own compressor and makeup gain, into a limiter. Patch sound into the Crossover and take it from the Limiter.',
  build({ module, wire }) {
    module('split', 'crossover', 0, 340);
    // Lower bands move slower: a fast compressor on bass follows the wave itself and distorts it.
    const bands: [string, ParamValues][] = [
      ['low', { threshold: -24, ratio: 4, attack: 0.03, release: 0.25 }],
      ['mid', { threshold: -24, ratio: 3, attack: 0.01, release: 0.15 }],
      ['high', { threshold: -30, ratio: 3, attack: 0.003, release: 0.08 }],
    ];
    bands.forEach(([band, settings], i) => {
      module(`${band}Comp`, 'compressor', 380, i * 400, settings);
      module(`${band}Gain`, 'amp', 760, i * 400 + 90, { level: 1.4 });
      wire('split', band, `${band}Comp`, 'in');
      wire(`${band}Comp`, 'out', `${band}Gain`, 'in');
      wire(`${band}Gain`, 'out', 'limit', 'in');
    });
    module('limit', 'limiter', 1140, 440);
  },
};

/** The first is what a new document starts with. */
export const PATCHES: Patch[] = [firstSong, supersawSong, multiband];

/** Space left between a patch and what's already on the canvas. */
const GAP = 300;

/**
 * Adds a patch to the canvas, below anything already there, and brings it into
 * view. It's one undo step and touches nothing else.
 */
export function addPatch(editor: Editor, patch: Patch) {
  const existing = editor.getCurrentPageBounds();
  const ids = new Map<string, TLShapeId>();
  const modules: Parameters<Builder['module']>[] = [];
  const wires: Parameters<Builder['wire']>[] = [];
  const clips: Parameters<Builder['clip']>[] = [];
  patch.build({ module: (...m) => modules.push(m), wire: (...w) => wires.push(w), clip: (...c) => clips.push(c) });

  const left = Math.min(...modules.map((m) => m[2]));
  const top = Math.min(...modules.map((m) => m[3]));
  const dx = existing ? existing.minX - left : 0;
  const dy = existing ? existing.maxY + GAP - top : 0;

  const wireIds = new Map<string, TLShapeId>();
  editor.run(() => {
    for (const [name, type, x, y, params] of modules) {
      const id = createShapeId();
      ids.set(name, id);
      editor.createShape({
        id,
        type: 'module',
        x: x + dx,
        y: y + dy,
        // The patch's own name for the module, so it can be found again.
        meta: { name },
        props: { moduleType: type, params: { ...defaultParams(getModule(type)!), ...params } },
      });
    }
    for (const [from, fromPort, to, toPort] of wires) {
      const id = createShapeId();
      editor.createShape({ id, type: 'wire', parentId: editor.getCurrentPageId(), index: getNextWireIndex(editor) });
      bindWire(editor, id, ids.get(from)!, { portId: fromPort, terminal: 'start' });
      bindWire(editor, id, ids.get(to)!, { portId: toPort, terminal: 'end' });
      wireIds.set(`${from} ${to} ${toPort}`, id);
    }
    for (const [x, y, axis, held, label] of clips) {
      const id = createClip(editor, held.map((w) => wireIds.get(w.join(' '))!), { x: x + dx, y: y + dy }, axis);
      if (label) editor.updateShape({ id, type: 'clip', props: { label } });
    }
    // A part arrives selected, ready to drag to where it's needed; a whole
    // song doesn't need moving.
    if (modules.some(([, type]) => type === 'output')) editor.selectNone();
    else editor.select(...ids.values());
  });
  // A frame later, when the viewport has been measured on first load.
  requestAnimationFrame(() => showModules(editor, [...ids.values()]));
}

function showModules(editor: Editor, ids: TLShapeId[]) {
  const bounds = ids.map((id) => editor.getShapePageBounds(id)).filter((b) => !!b);
  if (!bounds.length) return;
  const all = bounds[0].clone();
  for (const b of bounds) all.expand(b);
  // Leave room for the palette.
  const room = all.w * 0.12;
  all.x -= room;
  all.w += room;
  editor.zoomToBounds(all, { targetZoom: 1 });
}
