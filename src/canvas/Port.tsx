import { useEditor, useValue, type TLShapeId } from 'tldraw';
import type { PortSpec } from '../audio/types';
import { getModuleLayout } from './layout';
import { portState } from './ports';

/** The signal type a socket shows: plug shape, not colour, tells them apart. */
export function plugType(port: PortSpec) {
  if (port.kind !== 'audio') return 'gate';
  return port.modulation ? 'cv' : 'audio';
}

interface Props {
  shapeId: TLShapeId;
  moduleType: string;
  port: PortSpec;
  /** Inputs: a cable is plugged in. */
  patched?: boolean;
  /** A selected wire is attached here. */
  selected?: boolean;
  /** Outputs: how many wires leave this jack. */
  fanout?: number;
}

/**
 * A socket on the module's edge. Inputs sit on the left edge and show the
 * typed plug when patched (● audio, ○ CV, ■ gate); outputs are jacks on the
 * right edge, labelled outside, above the cable. Pressing one starts a wire.
 */
export function Port({ shapeId, moduleType, port, patched, selected, fanout = 0 }: Props) {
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

  const output = layout.terminal === 'start';
  const classes = [
    'port',
    output ? 'port-out' : 'port-in',
    `plug-${plugType(port)}`,
    `port-${state}`,
    patched && 'patched',
    selected && 'selected',
  ].filter(Boolean);

  return (
    <>
      <div
        className={classes.join(' ')}
        style={{ left: layout.x, top: layout.y }}
        title={`${port.label}${output ? ' out' : ' in'}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          editor.setCurrentTool('select.pointing_port', { shapeId, portId: port.id, terminal: layout.terminal });
        }}
      />
      {output && (
        <span className={`port-label ${selected ? 'selected' : ''}`} style={{ left: layout.x + 8, top: layout.y - 15 }}>
          {port.label}
          {fanout > 1 && ` ×${fanout}`}
        </span>
      )}
    </>
  );
}
