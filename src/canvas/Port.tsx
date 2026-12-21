import { useEditor, useValue, type TLShapeId } from 'tldraw';
import type { PortSpec } from '../audio/types';
import { getModuleLayout } from './layout';
import { portState } from './ports';

/** A port dot on a module's edge. Pressing it starts dragging out a wire. */
export function Port({ shapeId, moduleType, port }: { shapeId: TLShapeId; moduleType: string; port: PortSpec }) {
  const editor = useEditor();
  const layout = getModuleLayout(moduleType).ports[port.id];

  const state = useValue(
    'port state',
    () => {
      const { hinting, eligible } = portState.get(editor);
      if (hinting?.shapeId === shapeId && hinting.portId === port.id) return 'hinting';
      if (eligible && eligible.terminal === layout.terminal && eligible.kind === port.kind) return 'eligible';
      return eligible ? 'ineligible' : 'idle';
    },
    [editor, shapeId, port.id, port.kind, layout.terminal],
  );

  return (
    <div
      className={`port-dot kind-${port.kind} port-${state}`}
      style={{ left: layout.x, top: layout.y }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        editor.setCurrentTool('select.pointing_port', { shapeId, portId: port.id, terminal: layout.terminal });
      }}
    />
  );
}
