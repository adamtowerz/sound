import { useMemo } from 'react';
import { computed, useValue, type Editor, type TLShapeId } from 'tldraw';
import { isWireLit } from './clips';
import { nodeIdOf } from './scope';
import { getWireBindings } from './WireBindingUtil';

export interface InputConnection {
  wireId: TLShapeId;
  /** The module at the other end of the wire, as the engine knows it. */
  sourceId: string;
  sourcePort: string;
  selected: boolean;
}

/** What's plugged into one module, for drawing its sockets, knobs and jacks. */
export interface ModuleConnections {
  /** Wires arriving at each input port (only fully attached ones). */
  inputs: Record<string, InputConnection[]>;
  /** How many wires leave each output port. */
  fanout: Record<string, number>;
  /** Output ports with a selected wire attached. */
  selectedOutputs: string[];
}

function getModuleConnections(editor: Editor, shapeId: TLShapeId): ModuleConnections {
  const result: ModuleConnections = { inputs: {}, fanout: {}, selectedOutputs: [] };
  for (const binding of editor.getBindingsToShape(shapeId, 'wire')) {
    const wireId = binding.fromId;
    const port = binding.props.portId;
    if (binding.props.terminal === 'start') {
      result.fanout[port] = (result.fanout[port] ?? 0) + 1;
      if (isWireLit(editor, wireId)) result.selectedOutputs.push(port);
      continue;
    }
    const start = getWireBindings(editor, wireId).start;
    if (!start) continue;
    (result.inputs[port] ??= []).push({ wireId, sourceId: nodeIdOf(editor, start.toId), sourcePort: start.props.portId, selected: isWireLit(editor, wireId) });
  }
  return result;
}

export function useModuleConnections(editor: Editor, shapeId: TLShapeId): ModuleConnections {
  // Compared by content: every selection change recomputes this for every
  // module, but only the ones it concerns should render again.
  const connections = useMemo(
    () => computed('module connections', () => getModuleConnections(editor, shapeId), { isEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b) }),
    [editor, shapeId],
  );
  return useValue(connections);
}
