import { Handle, Position, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import { engine } from '../audio/engine';
import { getModule } from '../audio/modules';
import type { PortSpec } from '../audio/types';
import { usePatch, type ModuleNode as ModuleNodeType } from '../store/patch';
import { Keyboard } from './Keyboard';
import { ParamControl } from './ParamControl';
import { Scope } from './Scope';
import { useEngineStatus, usePreviewing } from './useEngine';

/** Renders any module from its definition: ports, parameters, and per-type extras. */
export const ModuleNode = memo(function ModuleNode({ id, type, data, selected }: NodeProps<ModuleNodeType>) {
  const def = getModule(type);
  const setParam = usePatch((s) => s.setParam);
  const previewing = usePreviewing() === id;
  useEngineStatus(); // re-render once analysers exist

  if (!def) return <div className="module unknown">Unknown module “{type}”</div>;

  const rows = Math.max(def.inputs.length, def.outputs.length);
  const scope = def.category === 'output' ? engine.masterAnalyser : previewing ? engine.previewAnalyser : null;

  return (
    <div className={`module cat-${def.category} ${selected ? 'selected' : ''}`} title={def.description}>
      <header>
        <span>{def.label}</span>
        {previewing && <span className="badge" title="Soloed while selected">preview</span>}
      </header>
      {rows > 0 && (
        <div className="ports">
          {Array.from({ length: rows }, (_, i) => (
            <div className="port-row" key={i}>
              <Port port={def.inputs[i]} side="in" />
              <Port port={def.outputs[i]} side="out" />
            </div>
          ))}
        </div>
      )}
      {type === 'keys' && <Keyboard nodeId={id} octave={Number(data.params.octave)} listen={!!selected} />}
      {def.params.length > 0 && (
        <div className="params">
          {def.params.map((spec) => (
            <ParamControl
              key={spec.id}
              spec={spec}
              value={data.params[spec.id] ?? spec.default}
              onChange={(value) => setParam(id, spec.id, value)}
            />
          ))}
        </div>
      )}
      {scope && <Scope analyser={scope} />}
    </div>
  );
});

function Port({ port, side }: { port: PortSpec | undefined; side: 'in' | 'out' }) {
  if (!port) return <span />;
  return (
    <div className={`port port-${side} kind-${port.kind} ${port.modulation ? 'mod' : ''}`}>
      <Handle
        type={side === 'in' ? 'target' : 'source'}
        position={side === 'in' ? Position.Left : Position.Right}
        id={port.id}
        className={`handle kind-${port.kind}`}
      />
      <span>{port.label}</span>
    </div>
  );
}
