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
import type { PointerEvent } from 'react';
import { engine } from '../audio/engine';
import { getModule } from '../audio/modules';
import type { ParamValue, ParamValues } from '../audio/types';
import { Keyboard } from '../ui/Keyboard';
import { ParamControl } from '../ui/ParamControl';
import { Scope } from '../ui/Scope';
import { useEngineStatus, usePreviewing } from '../ui/useEngine';
import { getModuleLayout, MODULE_WIDTH, PORT_RADIUS } from './layout';
import { Port } from './Port';

declare module 'tldraw' {
  export interface TLGlobalShapePropsMap {
    module: { moduleType: string; params: ParamValues };
  }
}

/** A synth module on the canvas. Its audio counterpart lives in the engine, keyed by shape id. */
export type ModuleShape = TLShape<'module'>;

export class ModuleShapeUtil extends ShapeUtil<ModuleShape> {
  static override type = 'module' as const;
  static override props: RecordProps<ModuleShape> = {
    moduleType: T.string,
    params: T.dict(T.string, T.or(T.number, T.string)),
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
    const layout = getModuleLayout(shape.props.moduleType);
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
      children: [new Rectangle2d({ width: MODULE_WIDTH, height: layout.height, isFilled: true }), ...ports],
    });
  }

  component(shape: ModuleShape) {
    return <ModuleView shape={shape} />;
  }

  getIndicatorPath(shape: ModuleShape) {
    const path = new Path2D();
    path.roundRect(0, 0, MODULE_WIDTH, getModuleLayout(shape.props.moduleType).height, 10);
    return path;
  }
}

function ModuleView({ shape }: { shape: ModuleShape }) {
  const editor = useEditor();
  const def = getModule(shape.props.moduleType);
  const layout = getModuleLayout(shape.props.moduleType);
  const selected = useValue('only selected', () => editor.getOnlySelectedShapeId() === shape.id, [editor, shape.id]);
  const previewing = usePreviewing() === shape.id;
  useEngineStatus(); // re-render once the engine (and its analysers) exist

  if (!def) {
    return (
      <HTMLContainer className="module unknown" style={{ width: MODULE_WIDTH, height: layout.height }}>
        Unknown module “{shape.props.moduleType}”
      </HTMLContainer>
    );
  }

  const setParam = (id: string, value: ParamValue) =>
    editor.updateShape({ id: shape.id, type: 'module', props: { params: { ...shape.props.params, [id]: value } } });

  // Controls handle their own pointer input instead of starting a canvas drag,
  // but still select the module, like clicking anywhere else on it. Selecting
  // happens in the capture phase, before controls (e.g. keys) handle the event.
  const controlProps = {
    onPointerDownCapture: () => {
      // One undo step per gesture, e.g. a whole slider drag.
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

  const rows = Math.max(def.inputs.length, def.outputs.length);

  return (
    <HTMLContainer
      className={`module cat-${def.category} ${selected ? 'selected' : ''}`}
      style={{ width: MODULE_WIDTH, height: layout.height }}
    >
      <header title={def.description}>
        <span>{def.label}</span>
        {previewing && <span className="badge">preview</span>}
      </header>
      {rows > 0 && (
        <div className="ports" style={{ height: `calc(${rows} * var(--port-row) + 2 * var(--ports-pad))` }}>
          {Array.from({ length: rows }, (_, i) => (
            <div className="port-row" key={i}>
              <span className={`port-label ${def.inputs[i]?.modulation ? 'mod' : ''}`}>{def.inputs[i]?.label}</span>
              <span className="port-label">{def.outputs[i]?.label}</span>
            </div>
          ))}
        </div>
      )}
      {layout.hasKeyboard && (
        <div className="interactive" {...controlProps}>
          <Keyboard nodeId={shape.id} octave={Number(shape.props.params.octave)} listen={selected} />
        </div>
      )}
      {def.params.length > 0 && (
        <div className="params interactive" {...controlProps}>
          {def.params.map((spec) => (
            <ParamControl
              key={spec.id}
              spec={spec}
              value={shape.props.params[spec.id] ?? spec.default}
              onChange={(value) => setParam(spec.id, value)}
            />
          ))}
        </div>
      )}
      {layout.hasScope && <Scope analyser={engine.getAnalyser(shape.id)} />}
      {[...def.inputs, ...def.outputs].map((port) => (
        <Port key={port.id} shapeId={shape.id} moduleType={def.type} port={port} />
      ))}
    </HTMLContainer>
  );
}
