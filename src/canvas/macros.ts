/**
 * A macro is a module made of other modules: its `macro` prop holds a patch of
 * its own, as the same records a canvas is made of. This works out what that
 * patch looks like from outside: its sockets and knobs, its size, and its
 * miniature. Each is worked out once per version of the patch.
 */
import { getIndices, type Editor, type TLBinding, type TLShape, type TLShapeId } from 'tldraw';
import { MACRO, type Patch } from '../audio/compile';
import type { GraphEdge } from '../audio/graph';
import { getModule } from '../audio/modules';
import type { ModuleDefinition, ParamValues, PortSpec } from '../audio/types';
import { defaultParams, num } from '../audio/util';
import { getModuleLayout, HEADER_HEIGHT, KNOB_COLUMN, macroLayout, type ModuleLayout } from './layout';
import type { ModuleShape } from './ModuleShapeUtil';

export interface MacroContent {
  name: string;
  shapes: TLShape[];
  bindings: TLBinding[];
}

/** Everything the canvas needs to know about a module, whether built in or a macro. */
export interface ModuleFacts {
  def: ModuleDefinition | undefined;
  layout: ModuleLayout;
  params: ParamValues;
}

export const isMacro = (shape: ModuleShape): shape is ModuleShape & { props: { macro: MacroContent } } => shape.props.moduleType === MACRO && !!shape.props.macro;
const isModule = (shape: TLShape): shape is ModuleShape => shape.type === 'module';
const isInterface = (shape: ModuleShape) => getModule(shape.props.moduleType)?.category === 'interface';

/** Something derived from a macro's patch, worked out once. */
function derived<T>(work: (content: MacroContent) => T): (content: MacroContent) => T {
  const cache = new WeakMap<MacroContent, T>();
  return (content) => {
    if (!cache.has(content)) cache.set(content, work(content));
    return cache.get(content)!;
  };
}

/** The modules among some shapes, placed on the canvas itself rather than within the groups they're in. */
export function placedModules(shapes: TLShape[]): ModuleShape[] {
  const byId = new Map<string, TLShape>(shapes.map((s) => [s.id, s]));
  return shapes.filter(isModule).map((s) => {
    let { x, y } = s;
    const start = byId.get(s.parentId);
    for (let group = start; group; group = byId.get(group.parentId)) {
      x += group.x;
      y += group.y;
    }
    return start ? { ...s, x, y } : s;
  });
}

/** The modules in each group among some shapes, counting those in groups within it. */
export function groupMembers(shapes: TLShape[]): Record<string, string[]> {
  const groups = new Map(shapes.flatMap((s) => (s.type === 'group' ? [[s.id as string, s] as const] : [])));
  const members: Record<string, string[]> = {};
  for (const s of shapes) {
    if (!isModule(s)) continue;
    for (let group = groups.get(s.parentId); group; group = groups.get(group.parentId)) (members[group.id] ??= []).push(s.id);
  }
  return members;
}

const modulesIn = derived((content) => placedModules(content.shapes));

const edgesIn = derived((content): GraphEdge[] => {
  const ends = new Map<string, { start?: TLBinding<'wire'>; end?: TLBinding<'wire'> }>();
  for (const b of content.bindings) {
    if (b.type !== 'wire') continue;
    const wire = b as TLBinding<'wire'>;
    ends.set(b.fromId, { ...ends.get(b.fromId), [wire.props.terminal]: wire });
  }
  return [...ends.values()].flatMap(({ start, end }) =>
    start && end ? [{ source: start.toId, sourceHandle: start.props.portId, target: end.toId, targetHandle: end.props.portId }] : [],
  );
});

/** Interface nodes on one side, in the order they appear on the macro: top to bottom. */
export function interfaceNodes(shapes: TLShape[], side: 'in' | 'out'): ModuleShape[] {
  const faces = (s: ModuleShape) => {
    const def = getModule(s.props.moduleType);
    return def?.category === 'interface' && (side === 'in' ? def.inputs : def.outputs).some((p) => p.outside);
  };
  return placedModules(shapes).filter(faces).sort((a, b) => a.y - b.y || a.x - b.x);
}

export const depthOf = (port: string) => `${port}.mod`;
const socketName = (s: ModuleShape) => String(s.props.params.name || getModule(s.props.moduleType)?.params.find((p) => p.id === 'name')?.default);

const factsOf = derived((content): ModuleFacts => {
  const params: ParamValues = {};
  const def: ModuleDefinition = {
    type: MACRO,
    label: content.name,
    category: 'processor',
    description: 'A macro: a patch in one node. Click its picture to open it.',
    inputs: [],
    outputs: [],
    params: [],
    create: () => {
      throw new Error('Macros are compiled into their parts, never built');
    },
  };
  for (const node of interfaceNodes(content.shapes, 'in')) {
    const { id } = node;
    const label = socketName(node);
    const outside = getModule(node.props.moduleType)!.inputs[0];
    const port: PortSpec = { id, label, kind: outside.kind };
    if (outside.param) {
      const p = { ...defaultParams(getModule(node.props.moduleType)!), ...node.props.params };
      const depth = depthOf(id);
      Object.assign(port, { modulation: true, param: id, depthParam: depth });
      def.params.push({ id, label, type: 'number', min: 0, max: 1, default: num(p.home) }, { id: depth, label: `${label} depth`, type: 'number', min: -1, max: 1, default: 1 });
      params[id] = p.value;
      params[depth] = p.depth;
    }
    def.inputs.push(port);
  }
  for (const node of interfaceNodes(content.shapes, 'out')) {
    def.outputs.push({ id: node.id, label: socketName(node), kind: getModule(node.props.moduleType)!.outputs[0].kind });
  }
  const { width, height } = boundsOf(content);
  return { def, params, layout: macroLayout(def, height / width) };
});

export function describeModule(shape: ModuleShape): ModuleFacts {
  if (isMacro(shape)) return factsOf(shape.props.macro);
  const { moduleType, params } = shape.props;
  return { def: getModule(moduleType), layout: getModuleLayout(moduleType), params };
}

/** Sets parameters of a module; a macro's are its Control in nodes' values. */
export function setModuleParams(editor: Editor, id: TLShapeId, changes: ParamValues) {
  // Read afresh rather than from a render, so rapid edits don't overwrite each other.
  const shape = editor.getShape(id);
  if (!shape || !isModule(shape)) return;
  if (!isMacro(shape)) {
    editor.updateShape({ id, type: 'module', props: { params: { ...shape.props.params, ...changes } } });
    return;
  }
  const { macro } = shape.props;
  const shapes = macro.shapes.map((s) => {
    if (!isModule(s)) return s;
    const params = { ...s.props.params };
    if (s.id in changes) params.value = changes[s.id];
    if (depthOf(s.id) in changes) params.depth = changes[depthOf(s.id)];
    return params.value === s.props.params.value && params.depth === s.props.params.depth ? s : { ...s, props: { ...s.props, params } };
  });
  editor.updateShape({ id, type: 'module', props: { macro: { ...macro, shapes } } });
}

/** A disabled macro passes its first input of each kind to its first output of that kind. */
const bypassOf = (content: MacroContent): Record<string, string> => {
  const first = (side: 'in' | 'out', type: string) => interfaceNodes(content.shapes, side).find((s) => s.props.moduleType === type)?.id;
  return Object.fromEntries(
    ['audio', 'notes', 'clock'].flatMap((kind) => {
      const from = first('in', `${kind}In`);
      const to = first('out', `${kind}Out`);
      return from && to ? [[to, from]] : [];
    }),
  );
};

export const patchOf: (content: MacroContent) => Patch = derived((content) => ({
  nodes: modulesIn(content).map((s) => ({ id: s.id, type: s.props.moduleType, params: s.props.params, disabled: s.props.disabled, patch: isMacro(s) ? patchOf(s.props.macro) : undefined })),
  edges: edgesIn(content),
  audioOuts: interfaceNodes(content.shapes, 'out').flatMap((s) => (s.props.moduleType === 'audioOut' ? [s.id] : [])),
  bypass: bypassOf(content),
  groups: groupMembers(content.shapes),
}));

/** The part of a macro's canvas worth picturing: its modules, without the interface nodes, which are the macro's own edges. */
const boundsOf = derived((content) => {
  const boxes = modulesIn(content)
    .filter((s) => !isInterface(s))
    .map((s) => ({ x: s.x, y: s.y, ...describeModule(s).layout }));
  if (!boxes.length) return { x: 0, y: 0, width: 2, height: 1 };
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
});

export interface Miniature {
  boxes: { id: string; label: string; type: string; disabled: boolean; x: number; y: number; width: number; height: number }[];
  /** Cables, with where each gets its signal. `gate`: notes or ticks, arriving at the given input. */
  cables: { source: string; port: string; target: string; targetPort: string; gate: boolean; from: { x: number; y: number }; to: { x: number; y: number } }[];
}

const MINIATURE_MARGIN = 14;

/**
 * The macro's insides, scaled to its data band. Cables at its interface run on
 * to the macro's own sockets and jacks, so a cable outside visibly carries on
 * into the parts it feeds.
 */
export const miniatureOf = derived((content): Miniature => {
  const { layout } = factsOf(content);
  const { width, height } = layout.band;
  const bounds = boundsOf(content);
  const scale = Math.min((width - MINIATURE_MARGIN * 2) / bounds.width, (height - MINIATURE_MARGIN * 2) / bounds.height, 0.4);
  const left = (width - bounds.width * scale) / 2;
  const top = (height - bounds.height * scale) / 2;
  const shapes = new Map(modulesIn(content).map((s) => [s.id as string, s]));

  const boxes = [...shapes.values()]
    .filter((s) => !isInterface(s))
    .map((s) => {
      const facts = describeModule(s);
      return {
        id: s.id,
        label: facts.def?.label ?? '',
        type: s.props.moduleType,
        disabled: !!s.props.disabled,
        x: left + (s.x - bounds.x) * scale,
        y: top + (s.y - bounds.y) * scale,
        width: facts.layout.width * scale,
        height: facts.layout.height * scale,
      };
    });

  const at = (id: string, port: string) => {
    const shape = shapes.get(id);
    if (!shape) return null;
    if (isInterface(shape)) {
      const own = layout.ports[id];
      return own && { x: own.x - KNOB_COLUMN, y: own.y - HEADER_HEIGHT };
    }
    const p = describeModule(shape).layout.ports[port];
    return p && { x: left + (shape.x + p.x - bounds.x) * scale, y: top + (shape.y + p.y - bounds.y) * scale };
  };
  const cables = edgesIn(content).flatMap((e) => {
    const from = at(e.source, e.sourceHandle);
    const to = at(e.target, e.targetHandle);
    const shape = shapes.get(e.source);
    const kind = shape && describeModule(shape).def?.outputs.find((p) => p.id === e.sourceHandle)?.kind;
    // Sockets are on the macro's far left; the picture starts beside the knobs.
    return from && to ? [{ source: e.source, port: e.sourceHandle, target: e.target, targetPort: e.targetHandle, gate: kind !== 'audio', from: { x: Math.max(0, from.x), y: from.y }, to }] : [];
  });
  return { boxes, cables };
});

/** How many modules a macro stands for, counting those inside macros within it. */
export const moduleCount: (content: MacroContent) => number = derived((content) =>
  modulesIn(content).reduce((n, s) => n + (isInterface(s) ? 0 : isMacro(s) ? moduleCount(s.props.macro) : 1), 0),
);

export const PAGE = 'page:page' as TLShape['parentId'];

/** Puts records in order for a canvas of their own: wires at the back, then clips, then modules. */
export function arrange(shapes: TLShape[]): TLShape[] {
  const rank = (s: TLShape) => ['wire', 'clip', 'module'].indexOf(s.type);
  const sorted = [...shapes].sort((a, b) => rank(a) - rank(b) || (a.index < b.index ? -1 : 1));
  const indices = getIndices(sorted.length);
  return sorted.map((s, i) => ({ ...s, parentId: PAGE, index: indices[i] }));
}

const shapeRecord = (id: string, type: 'module' | 'wire', x: number, y: number, props: object) =>
  ({ id, typeName: 'shape', type, x, y, rotation: 0, index: 'a1', parentId: PAGE, isLocked: false, opacity: 1, meta: {}, props }) as unknown as TLShape;

export function moduleRecord(id: string, type: string, x: number, y: number, params: ParamValues = {}): TLShape {
  return shapeRecord(id, 'module', x, y, { moduleType: type, params: { ...defaultParams(getModule(type)!), ...params } });
}

/** A wire and the two bindings that attach it. */
export function wireRecords(id: string, from: string, fromPort: string, to: string, toPort: string): { shape: TLShape; bindings: TLBinding[] } {
  const bind = (terminal: 'start' | 'end', toId: string, portId: string) =>
    ({ id: `binding:${id.slice('shape:'.length)}-${terminal}`, typeName: 'binding', type: 'wire', fromId: id, toId, props: { portId, terminal }, meta: {} }) as unknown as TLBinding;
  return { shape: shapeRecord(id, 'wire', 0, 0, { start: { x: 0, y: 0 }, end: { x: 0, y: 0 } }), bindings: [bind('start', from, fromPort), bind('end', to, toPort)] };
}
