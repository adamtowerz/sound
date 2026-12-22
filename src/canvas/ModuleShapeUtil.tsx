import {
  Circle2d,
  Group2d,
  HTMLContainer,
  Rectangle2d,
  ShapeUtil,
  T,
  useEditor,
  useValue,
  type RecordProps,
  type TLShape,
} from 'tldraw';
import { useRef, type PointerEvent } from 'react';
import { engine } from '../audio/engine';
import { depthSpan } from '../audio/patchable';
import type { ModuleDefinition, ParamValue, ParamValues, PortSpec } from '../audio/types';
import { num } from '../audio/util';
import { Keyboard } from '../ui/Keyboard';
import { Knob, formatParam, type LiveState } from '../ui/Knob';
import { ArrangerGrid } from '../ui/ArrangerGrid';
import { ClockView } from '../ui/ClockView';
import { SequencerGrid } from '../ui/SequencerGrid';
import { useFrame } from '../ui/frames';
import { activityColor, COLORS, formatDb, latest, levels, meterUnit } from '../ui/signal';
import { useEngineStatus, useIsPreviewing } from '../ui/useEngine';
import { DELAY_FEEDBACK_WARNING, Viz } from '../ui/Viz';
import { audioFocus, holdsAudioFocus } from './audioFocus';
import { useModuleConnections, type InputConnection } from './connections';
import { HEADER_HEIGHT, KNOB_Y, PORT_RADIUS, ROW_HEIGHT, type RowLayout } from './layout';
import { MacroBand, SocketBand } from './MacroBand';
import { describeModule, moduleCount, setModuleParams, type MacroContent } from './macros';
import { Port } from './Port';
import { nodeIdOf } from './scope';

declare module 'tldraw' {
  export interface TLGlobalShapePropsMap {
    module: {
      moduleType: string;
      params: ParamValues;
      /** What's inside, if it's a macro (see macros.ts). */
      macro?: MacroContent;
      disabled?: boolean;
    };
  }
}

/** A synth module on the canvas. Its audio counterpart lives in the engine, keyed by shape id. */
export type ModuleShape = TLShape<'module'>;

export class ModuleShapeUtil extends ShapeUtil<ModuleShape> {
  static override type = 'module' as const;
  static override props: RecordProps<ModuleShape> = {
    moduleType: T.string,
    params: T.dict(T.string, T.or(T.number, T.string)),
    // Optional, so documents saved before it existed still load.
    disabled: T.boolean.optional(),
    // The records inside were checked by the canvas they were made on.
    macro: T.object({ name: T.string, shapes: T.arrayOf(T.any), bindings: T.arrayOf(T.any) }).optional() as T.Validatable<MacroContent | undefined>,
  };

  getDefaultProps(): ModuleShape['props'] {
    return { moduleType: 'oscillator', params: {} };
  }

  override canEdit() {
    return false;
  }
  override canResize() {
    return false;
  }
  override hideResizeHandles() {
    return true;
  }
  override hideRotateHandle() {
    return true;
  }
  override hideSelectionBoundsBg() {
    return true;
  }
  override hideSelectionBoundsFg() {
    return true;
  }

  getGeometry(shape: ModuleShape) {
    const { layout } = describeModule(shape);
    // Port hit areas stick out past the body; flagging them as labels keeps
    // them out of the selection bounds (a trick from tldraw's workflow kit).
    const ports = Object.values(layout.ports).map(
      (p) =>
        new Circle2d({
          x: p.x - PORT_RADIUS,
          y: p.y - PORT_RADIUS,
          radius: PORT_RADIUS,
          isFilled: true,
          isLabel: true,
          excludeFromShapeBounds: true,
        }),
    );
    return new Group2d({
      children: [new Rectangle2d({ width: layout.width, height: layout.height, isFilled: true }), ...ports],
    });
  }

  component(shape: ModuleShape) {
    return <ModuleView shape={shape} />;
  }

  getIndicatorPath(shape: ModuleShape) {
    const path = new Path2D();
    // tldraw would draw its blue outline over the purple edge.
    if (audioFocus.get() === nodeIdOf(this.editor, shape.id)) return path;
    const { width, height } = describeModule(shape).layout;
    path.rect(0, 0, width, height);
    return path;
  }
}

function ModuleView({ shape }: { shape: ModuleShape }) {
  const editor = useEditor();
  const { def, layout, params } = describeModule(shape);
  const nodeId = nodeIdOf(editor, shape.id);
  const selected = useValue('only selected', () => editor.getOnlySelectedShapeId() === shape.id, [editor, shape.id]);
  const previewing = useIsPreviewing(nodeId);
  const focus = useValue('audio focus', () => (audioFocus.get() === nodeId ? 'focused' : holdsAudioFocus(nodeId) ? 'holds-focus' : ''), [nodeId]);
  // With no blue outline to show it, a focused module in a selection of several needs to know too.
  const focusedSelected = useValue('focused selected', () => audioFocus.get() === nodeId && editor.getSelectedShapeIds().includes(shape.id), [editor, nodeId, shape.id]);
  const connections = useModuleConnections(editor, shape.id);
  useEngineStatus(); // re-render once the engine (and its analysers) exist

  if (!def) {
    return (
      <HTMLContainer className="module unknown" style={{ width: layout.width, height: layout.height }}>
        Unknown module “{shape.props.moduleType}”
      </HTMLContainer>
    );
  }

  const setParam = (id: string, value: ParamValue) => {
    // Set from inside, a macro's knob rests there: it's what it resets to outside.
    const changes: ParamValues = { [id]: value };
    if (def.type === 'controlIn' && id === 'value') changes.home = String(value);
    setModuleParams(editor, shape.id, changes);
  };

  // Controls handle their own pointer input instead of starting a canvas drag,
  // but still select the module, like clicking anywhere else on it. Selecting
  // happens in the capture phase, before controls (e.g. keys) handle the event.
  const controlProps = {
    onPointerDownCapture: () => {
      // One undo step per gesture, e.g. a whole knob drag.
      editor.markHistoryStoppingPoint('edit module');
      if (editor.getOnlySelectedShapeId() !== shape.id) editor.select(shape.id);
    },
    onPointerDown: (e: PointerEvent) => e.stopPropagation(),
    // Hand keyboard focus back to the canvas so shortcuts like undo keep working.
    onPointerUp: (e: PointerEvent) => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && e.currentTarget.contains(focused)) focused.blur();
    },
  };

  const disabled = !!shape.props.disabled;
  const warn = !disabled && isWarning(def, params);
  const live = (id: string) => liveValue(def, params, connections.inputs, id);
  const { band } = layout;

  return (
    <HTMLContainer
      className={`module ${band.kind === 'macro' ? 'macro' : ''} ${selected ? 'selected' : ''} ${warn ? 'warn' : ''} ${disabled ? 'disabled' : ''}`}
      style={{ width: layout.width, height: layout.height }}
    >
      <ModuleHeader def={def} nodeId={nodeId} params={params} liveValue={live} badge={focus === 'focused' ? 'Focus' : previewing ? 'Solo' : undefined} warn={warn} disabled={disabled} parts={shape.props.macro && moduleCount(shape.props.macro)} />
      {band.x > 0 && (
        <div className="knob-column interactive" {...controlProps}>
          {layout.rows.map((row) => (
            <div className="row" key={row.id} style={{ top: row.y - KNOB_Y - HEADER_HEIGHT, height: ROW_HEIGHT }}>
              <RowControl
                row={row}
                nodeId={nodeId}
                params={params}
                liveValue={live}
                cables={row.port ? connections.inputs[row.port.id] : undefined}
                warn={warn && row.param?.id === 'feedback'}
                setParam={setParam}
              />
            </div>
          ))}
        </div>
      )}
      <div className="band" style={{ left: band.x, top: band.y, width: band.width, height: band.height }}>
        {shape.props.macro ? (
          <MacroBand shape={shape} macro={shape.props.macro} nodeId={nodeId} layout={layout} />
        ) : band.kind === 'socket' ? (
          <div className="interactive band-ui" onPointerDownCapture={controlProps.onPointerDownCapture} onPointerDown={controlProps.onPointerDown}>
            <SocketBand shape={shape} params={params} setParam={setParam} />
          </div>
        ) : band.kind === 'keyboard' ? (
          <div className="interactive band-ui" {...controlProps}>
            <Keyboard nodeId={nodeId} octave={Number(params.octave)} listen={selected} />
          </div>
        ) : band.kind === 'sequencer' ? (
          <div className="interactive band-ui" {...controlProps}>
            <SequencerGrid
              nodeId={nodeId}
              pattern={String(params.pattern ?? '')}
              octave={Number(params.octave)}
              onChange={(pattern) => setParam('pattern', pattern)}
            />
          </div>
        ) : band.kind === 'arranger' ? (
          <div className="interactive band-ui" {...controlProps}>
            <ArrangerGrid
              nodeId={nodeId}
              sequence={String(params.sequence ?? '')}
              length={Math.round(num(params.length ?? 16))}
              onChange={(v) => setParam('sequence', v)}
            />
          </div>
        ) : band.kind === 'clock' ? (
          <div className="interactive band-ui" {...controlProps}>
            <ClockView nodeId={nodeId} />
          </div>
        ) : (
          <Viz kind={band.kind} nodeId={nodeId} moduleType={def.type} params={params} liveValue={live} width={band.width} height={band.height} />
        )}
      </div>
      {focus && <FocusRing holds={focus === 'holds-focus'} selected={focusedSelected} />}
      {def.inputs.filter((p) => !p.outside).map((port) => {
        const conns = connections.inputs[port.id] ?? [];
        return (
          <Port
            key={port.id}
            shapeId={shape.id}
            layout={layout.ports[port.id]}
            port={port}
            patched={conns.length > 0}
            selected={conns.some((c) => c.selected)}
          />
        );
      })}
      {def.outputs.filter((p) => !p.outside).map((port) => (
        <Port
          key={port.id}
          shapeId={shape.id}
          layout={layout.ports[port.id]}
          port={port}
          fanout={connections.fanout[port.id]}
          selected={connections.selectedOutputs.includes(port.id)}
        />
      ))}
    </HTMLContainer>
  );
}

/**
 * The purple edge of the module with audio focus, or around a macro that holds
 * it. As thick on screen at any zoom, like tldraw's selection outline.
 */
function FocusRing({ holds, selected }: { holds: boolean; selected: boolean }) {
  const editor = useEditor();
  const zoom = useValue('zoom', () => editor.getZoomLevel(), [editor]);
  return <div className={`focus-ring ${holds ? 'around' : ''}`} style={{ borderWidth: (selected ? 2.5 : 1.5) / zoom }} />;
}

/** The combined value of the signals on some cables right now. */
function signalNow(cables: InputConnection[]): number {
  return cables.reduce((sum, c) => {
    const a = engine.getAnalyser(c.sourceId, c.sourcePort);
    return sum + (a ? latest(a) : 0);
  }, 0);
}

/** The combined level of the sounds on some cables, taking them as unrelated to each other. */
function levelNow(cables: InputConnection[]): number {
  return Math.sqrt(
    cables.reduce((sum, c) => {
      const a = engine.getAnalyser(c.sourceId, c.sourcePort);
      return sum + (a ? levels(a).rms ** 2 : 0);
    }, 0),
  );
}

/** A number parameter's value right now: where it's set, plus what every cable into it adds. */
function liveValue(def: ModuleDefinition, params: ParamValues, inputs: Record<string, InputConnection[]>, id: string): number {
  const param = def.params.find((p) => p.id === id);
  if (param?.type !== 'number') return 0;
  const base = num(params[id] ?? param.default);
  const port = def.inputs.find((p) => p.param === id && p.modulation);
  const cables = port ? inputs[port.id] : undefined;
  if (!port?.depthParam || !cables) return base;
  const depth = def.params.find((p) => p.id === port.depthParam);
  const amount = num(params[port.depthParam] ?? (depth?.type === 'number' ? depth.default : 0));
  return Math.min(param.max, Math.max(param.min, base + depthSpan(port, param, amount) * signalNow(cables)));
}

/** Whether an input's knob sets nothing but how strongly its cable acts, rather than a value the cable adds to. */
const onlyScalesCable = (port?: PortSpec) => !!port?.modulation && !port.depthParam;

/** Values that make a module ring, clip or run away get flagged in amber. */
function isWarning(def: ModuleDefinition, params: ParamValues) {
  return def.type === 'delay' && num(params.feedback) >= DELAY_FEEDBACK_WARNING;
}

/** Status light, name, and one live readout. */
function ModuleHeader({ def, nodeId, params, liveValue, badge, warn, disabled, parts }: { def: ModuleDefinition; nodeId: string; params: ParamValues; liveValue(id: string): number; badge?: string; warn: boolean; disabled: boolean; parts?: number }) {
  const led = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const liveRef = useRef(liveValue);
  liveRef.current = liveValue;

  const light = useRef('');

  useFrame(nodeId, (_, settle) => {
    if (!settle) return;
    const analyser = engine.getAnalyser(nodeId);
    const status = engine.getStatus(nodeId);
    let activity = analyser ? meterUnit(levels(analyser).rms) : 0;
    if (['sequencer', 'arranger', 'clock', 'rate'].includes(def.type)) activity = status?.playing ? 1 : 0;
    if (def.category === 'interface' && !analyser) activity = engine.isGateOpen(nodeId, 'in') ? 1 : 0;
    if (def.type === 'valve') activity = status?.values?.open ? 1 : 0;
    if (disabled) activity = 0;
    const color = warn ? COLORS.warning : activityColor('#3A424C', COLORS.bright, activity * 1.4);
    if (led.current && color !== light.current) led.current.style.background = light.current = color;
    const value = disabled ? 'Disabled' : parts !== undefined ? `${parts} ${parts === 1 ? 'module' : 'modules'}` : readout(def, paramsRef.current, liveRef.current, nodeId, analyser);
    if (text.current && text.current.textContent !== value) text.current.textContent = value;
  });

  return (
    <header title={def.description}>
      <span className="led" ref={led} />
      <span className="title">{def.label}</span>
      {badge && <span className="badge">{badge}</span>}
      <span className="readout" ref={text} />
    </header>
  );
}

function readout(def: ModuleDefinition, p: ParamValues, liveValue: (id: string) => number, nodeId: string, analyser: AnalyserNode | null): string {
  const spec = (id: string) => def.params.find((s) => s.id === id);
  const fmt = (id: string, value = p[id]) => {
    const s = spec(id);
    return s && s.type !== 'data' ? formatParam(s, value) : String(value);
  };
  switch (def.type) {
    case 'oscillator': {
      const f = engine.getStatus(nodeId)?.values?.frequency ?? num(p.frequency);
      return fmt('frequency', f);
    }
    case 'noise': return fmt('color');
    case 'lfo': return fmt('rate');
    case 'envelope': return analyser ? latest(analyser).toFixed(2) : '0.00';
    case 'filter': return `fc ${fmt('cutoff', liveValue('cutoff'))}`;
    case 'controlIn': return analyser ? latest(analyser).toFixed(2) : fmt('value');
    case 'audioIn':
    case 'audioOut':
    case 'amp': return analyser ? formatDb(levels(analyser).rms) : '−∞ dB';
    case 'reverb': return `Decay ${num(p.decay).toFixed(1)} s`;
    case 'delay': return `Feedback ${num(p.feedback).toFixed(2)}`;
    case 'output': return analyser ? `Peak ${formatDb(levels(analyser).peak)}` : '—';
    case 'keys': return `C${p.octave}`;
    case 'sequencer': {
      const s = engine.getStatus(nodeId);
      return s?.playing && s.step !== undefined ? `Step ${s.step + 1}/16` : 'Waiting';
    }
    case 'arranger': {
      const s = engine.getStatus(nodeId);
      if (!s?.playing || s.step === undefined) return 'Waiting for clock';
      const mask = s.values?.lanes ?? 0;
      const lanes = [...'ABCD'].filter((_, i) => mask & (1 << i)).join('+');
      return `Step ${s.step + 1} → ${lanes || 'rest'}`;
    }
    case 'crossover': return `${fmt('lowSplit', liveValue('lowSplit'))} / ${fmt('highSplit', liveValue('highSplit'))}`;
    case 'upward': {
      const r = -(engine.getStatus(nodeId)?.values?.reduction ?? 0);
      return `Lift ${r > 0.05 ? '+' : ''}${Math.max(0, r).toFixed(1)} dB`;
    }
    case 'limiter':
    case 'compressor': {
      const r = engine.getStatus(nodeId)?.values?.reduction ?? 0;
      return `GR ${r > 0.05 ? '−' : ''}${r.toFixed(1)} dB`;
    }
    case 'valve': return engine.getStatus(nodeId)?.values?.open ? 'Open' : 'Closed';
    case 'rate': {
      const mult = Math.round(num(p.mult));
      const div = Math.round(num(p.div));
      if (mult === div) return '×1';
      if (mult === 1) return `÷${div}`;
      if (div === 1) return `×${mult}`;
      return `×${mult}/${div}`;
    }
    case 'clock': {
      const s = engine.getStatus(nodeId);
      return s?.playing ? fmt('tempo') : 'Stopped';
    }
  }
  return '';
}

/**
 * One row of the knob column. With a parameter it's a knob; a patched cable
 * then acts on it, shown live on the knob. Gate inputs show a light instead,
 * and audio inputs without a parameter show their incoming level.
 */
function RowControl({
  row,
  nodeId,
  params,
  liveValue,
  cables = [],
  warn,
  setParam,
}: {
  row: RowLayout;
  nodeId: string;
  params: ParamValues;
  liveValue(id: string): number;
  /** What's plugged into the row's socket. */
  cables?: InputConnection[];
  warn: boolean;
  setParam(id: string, value: ParamValue): void;
}) {
  const { port, param, depth } = row;
  const liveRef = useRef(liveValue);
  liveRef.current = liveValue;
  const patched = cables.length > 0;
  const label = param && port?.param ? param.label : row.label;

  if (port && port.kind !== 'audio' && !param)
    return <GateLight nodeId={nodeId} port={port.id} label={label} patched={patched} text={port.kind === 'note' ? 'Notes' : 'Trig'} />;

  let live: (() => LiveState | null) | undefined;
  if (patched && port) {
    if (port.kind !== 'audio' && param) {
      // Notes set this parameter (an oscillator's pitch, a sequencer's pattern): show what they set it to.
      live = () => {
        const v = engine.getStatus(nodeId)?.values?.[param.id];
        if (v === undefined) return null;
        return param.type === 'enum' ? { text: param.options[v] ?? '' } : { value: v };
      };
    } else if (port.modulation && param?.type === 'number' && depth) {
      live = () => ({ value: liveRef.current(param.id) });
    } else if (port.modulation) {
      live = () => {
        const range = param?.type === 'number' ? param.max - param.min : 1;
        return { meter: Math.min(1, Math.abs(signalNow(cables)) / range) };
      };
    } else {
      live = () => {
        const rms = levelNow(cables);
        return { meter: meterUnit(rms), text: param ? undefined : formatDb(rms) };
      };
    }
  }

  return (
    <Knob
      nodeId={nodeId}
      label={label}
      param={param}
      value={param ? params[param.id] ?? param.default : undefined}
      onChange={param ? (v) => setParam(param.id, v) : undefined}
      depth={
        depth && patched
          ? {
              spec: depth,
              value: num(params[depth.id] ?? depth.default),
              span: param?.type === 'number' && port ? depthSpan(port, param, num(params[depth.id] ?? depth.default)) : 0,
              onChange: (v) => setParam(depth.id, v),
            }
          : undefined
      }
      live={live}
      selected={cables.some((c) => c.selected)}
      idle={!patched && !!param && onlyScalesCable(port)}
      warn={warn}
    />
  );
}

function GateLight({ nodeId, port, label, patched, text }: { nodeId: string; port: string; label: string; patched: boolean; text: string }) {
  const light = useRef<HTMLSpanElement>(null);
  useFrame(nodeId, () => {
    if (light.current) light.current.classList.toggle('on', engine.isGateOpen(nodeId, port));
  }, { active: patched });
  return (
    <div className="knob gate">
      <span className="gate-light" ref={light} />
      <span className="knob-label">{label}</span>
      <span className="knob-value">{patched ? text : '—'}</span>
    </div>
  );
}

