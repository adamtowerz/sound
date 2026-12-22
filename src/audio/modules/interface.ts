/**
 * The nodes that make up a macro's interface: each one inside a macro is a
 * socket on the outside of it. They only pass on what arrives; notes and ticks
 * don't even stop here, being routed straight through (see compile.ts).
 */
import type { ModuleContext, ModuleDefinition, ModuleInstance, ParamSpec, ParamValues, PortKind, PortSpec } from '../types';
import { glide, num } from '../util';

const name = (value: string): ParamSpec => ({ id: 'name', type: 'data', default: value });
/** The side facing out of the macro: wired by the macro's own cables, never on the canvas inside. */
const outside = (port: Omit<PortSpec, 'id' | 'label'>, side: 'in' | 'out'): PortSpec => ({ id: side, label: side === 'in' ? 'In' : 'Out', ...port, outside: true });

const nothing = (): ModuleInstance => ({ inputs: {}, outputs: {}, setParam() {}, dispose() {} });

function wireThrough({ ctx }: ModuleContext): ModuleInstance {
  const node = new GainNode(ctx);
  return { inputs: { in: node }, outputs: { out: node }, setParam() {}, dispose: () => node.disconnect() };
}

function passage(type: string, label: string, side: 'in' | 'out', kind: PortKind, socket: string, description: string): ModuleDefinition {
  const inside: PortSpec = { id: side === 'in' ? 'out' : 'in', label: side === 'in' ? 'Out' : 'In', kind };
  return {
    type,
    label,
    category: 'interface',
    description,
    inputs: [side === 'in' ? outside({ kind }, 'in') : inside],
    outputs: [side === 'in' ? inside : outside({ kind }, 'out')],
    params: [name(socket)],
    create: kind === 'audio' ? wireThrough : nothing,
  };
}

/**
 * A knob on the outside of the macro, and the socket beside it: puts out the
 * knob's value plus whatever is patched into it. `home` is where the macro's
 * knob resets to.
 */
export const controlIn: ModuleDefinition = {
  type: 'controlIn',
  label: 'Control in',
  category: 'interface',
  description: 'A knob and modulation socket on the macro. Patch it into the parameters it should move; each one’s ring sets how far.',
  inputs: [outside({ kind: 'audio', modulation: true, param: 'value', depthParam: 'depth' }, 'in')],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [
    { id: 'value', label: 'Value', type: 'number', min: 0, max: 1, default: 0 },
    { id: 'depth', label: 'Depth', type: 'number', min: -1, max: 1, default: 1 },
    { id: 'home', type: 'data', default: '0' },
    name('Control'),
  ],
  create({ ctx }: ModuleContext, p: ParamValues) {
    const knob = new ConstantSourceNode(ctx, { offset: num(p.value) });
    const cable = new GainNode(ctx, { gain: num(p.depth) });
    const sum = new GainNode(ctx);
    knob.connect(sum);
    cable.connect(sum);
    knob.start();
    return {
      inputs: { in: cable },
      outputs: { out: sum },
      setParam(id, value) {
        if (id === 'value') glide(knob.offset, num(value), ctx);
        if (id === 'depth') glide(cable.gain, num(value), ctx);
      },
      dispose() {
        knob.stop();
        for (const node of [knob, cable, sum]) node.disconnect();
      },
    };
  },
};

/**
 * What the engine builds for an Audio out: the same, plus a way for the
 * macro's input to go straight to it while the macro is disabled (see
 * compile.ts). Never on a canvas.
 */
export const macroOut: ModuleDefinition = {
  type: 'macroOut',
  label: 'Audio out',
  category: 'interface',
  description: 'An audio output of a macro.',
  inputs: [
    { id: 'in', label: 'In', kind: 'audio' },
    { id: 'through', label: 'Through', kind: 'audio' },
  ],
  outputs: [{ id: 'out', label: 'Out', kind: 'audio' }],
  params: [name('Out')],
  bypass: { out: 'through' },
  create({ ctx }) {
    const node = new GainNode(ctx);
    const through = new GainNode(ctx);
    return {
      inputs: { in: node, through },
      outputs: { out: node },
      setParam() {},
      dispose() {
        node.disconnect();
        through.disconnect();
      },
    };
  },
};

export const INTERFACE: ModuleDefinition[] = [
  passage('audioIn', 'Audio in', 'in', 'audio', 'In', 'A socket on the macro that takes sound.'),
  controlIn,
  passage('notesIn', 'Notes in', 'in', 'note', 'Notes', 'A socket on the macro that takes notes.'),
  passage('clockIn', 'Clock in', 'in', 'trigger', 'Clk', 'A socket on the macro that takes clock ticks and resets.'),
  passage('audioOut', 'Audio out', 'out', 'audio', 'Out', 'A jack on the macro that puts out sound or modulation.'),
  passage('notesOut', 'Notes out', 'out', 'note', 'Notes', 'A jack on the macro that puts out notes.'),
  passage('clockOut', 'Clock out', 'out', 'trigger', 'Clk', 'A jack on the macro that puts out clock ticks and resets.'),
];
