/** The macros the palette offers. They're ordinary macros: open one to see how it works, or change it. */
import type { TLBinding, TLShape } from 'tldraw';
import type { ParamValues } from '../audio/types';
import { arrange, moduleRecord, wireRecords, type MacroContent } from './macros';

interface MacroBuilder {
  module(name: string, type: string, x: number, y: number, params?: ParamValues): void;
  wire(from: string, fromPort: string, to: string, toPort: string): void;
}

export interface BuiltInMacro {
  id: string;
  label: string;
  description: string;
  content: MacroContent;
}

export function buildMacro(name: string, build: (b: MacroBuilder) => void): MacroContent {
  const shapes: TLShape[] = [];
  const bindings: TLBinding[] = [];
  build({
    module: (id, type, x, y, params) => shapes.push(moduleRecord(`shape:${id}`, type, x, y, params)),
    wire(from, fromPort, to, toPort) {
      const wire = wireRecords(`shape:wire${shapes.length}`, `shape:${from}`, fromPort, `shape:${to}`, toPort);
      shapes.push(wire.shape);
      bindings.push(...wire.bindings);
    },
  });
  return { name, shapes: arrange(shapes), bindings };
}

const control = (name: string, value: number): ParamValues => ({ name, value, home: String(value) });

/**
 * The "over the top" multiband compressor: three bands, each with quiet parts
 * turned up and loud parts turned down until little is left but density. After
 * the well-known preset, with thresholds higher to suit the levels here.
 *
 * Depth fades between the squeezed bands and the same bands untouched. Those
 * come from after the split, which turns the phase, so the two never cancel.
 */
const ott = buildMacro('OTT', ({ module, wire }) => {
  module('in', 'audioIn', -300, 420, { name: 'In' });
  module('depth', 'controlIn', -300, 1000, control('Depth', 1));
  module('split', 'crossover', 0, 340, { lowSplit: 88, highSplit: 2500 });
  // Knobs run 0 to 1 and the bands' cables are at depth 2, so half way is unity gain.
  const bands: [string, string, number, ParamValues, ParamValues][] = [
    ['low', 'Low', 0.9, { threshold: -30, attack: 0.048, release: 0.28 }, { threshold: -23, attack: 0.048, release: 0.28 }],
    ['mid', 'Mid', 0.75, { threshold: -31, attack: 0.022, release: 0.28 }, { threshold: -20, attack: 0.022, release: 0.28 }],
    ['high', 'High', 0.9, { threshold: -30, attack: 0.014, release: 0.13 }, { threshold: -25, attack: 0.014, release: 0.13 }],
  ];
  bands.forEach(([band, name, gain, up, down], i) => {
    const y = i * 400;
    module(`${band}Knob`, 'controlIn', -300, 1120 + i * 120, control(name, gain));
    module(`${band}Up`, 'upward', 380, y, { ratio: 4.2, ...up });
    module(`${band}Down`, 'compressor', 760, y, { ratio: 20, ...down });
    module(`${band}Gain`, 'amp', 1140, y + 90, { level: 0, cvDepth: 2 });
    wire('split', band, `${band}Up`, 'in');
    wire(`${band}Up`, 'out', `${band}Down`, 'in');
    wire(`${band}Down`, 'out', `${band}Gain`, 'in');
    wire(`${band}Knob`, 'out', `${band}Gain`, 'cv');
    wire(`${band}Gain`, 'out', 'wet', 'in');
    wire('split', band, 'dry', 'in');
  });
  module('wet', 'amp', 1520, 490, { level: 0 });
  module('dry', 'amp', 1520, 1170, { level: 1, cvDepth: -1 });
  wire('in', 'out', 'split', 'in');
  wire('depth', 'out', 'wet', 'cv');
  wire('depth', 'out', 'dry', 'cv');
  module('out', 'audioOut', 1900, 520, { name: 'Out' });
  wire('wet', 'out', 'out', 'in');
  wire('dry', 'out', 'out', 'in');
});

const empty = buildMacro('Macro', ({ module }) => {
  module('in', 'audioIn', 0, 0, { name: 'In' });
  module('out', 'audioOut', 800, 0, { name: 'Out' });
});

export const BUILT_IN_MACROS: BuiltInMacro[] = [
  { id: 'new', label: 'New macro', description: 'An empty macro: click its picture to open it, and build a patch between its sockets.', content: empty },
  { id: 'ott', label: 'OTT', description: 'Extreme three-band compression, upward and downward. Depth: how much of it. Low, Mid, High: gain of each band, half way is unity.', content: ott },
];
