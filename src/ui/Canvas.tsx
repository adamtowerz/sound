import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useReactFlow,
  type Edge,
  type IsValidConnection,
  type NodeTypes,
} from '@xyflow/react';
import { useMemo, type DragEvent } from 'react';
import { canConnect, findPort } from '../audio/graph';
import { MODULES } from '../audio/modules';
import { usePatch } from '../store/patch';
import { ModuleNode } from './ModuleNode';
import { DRAG_TYPE } from './Palette';

const nodeTypes: NodeTypes = Object.fromEntries(MODULES.map((m) => [m.type, ModuleNode]));

export function Canvas() {
  const { nodes, edges, onNodesChange, onEdgesChange, onConnect, addModule } = usePatch();
  const { screenToFlowPosition } = useReactFlow();

  const typeOf = useMemo(() => new Map(nodes.map((n) => [n.id, n.type ?? ''])), [nodes]);

  const isValidConnection: IsValidConnection = (c) => {
    const s = typeOf.get(c.source);
    const t = typeOf.get(c.target);
    return !!s && !!t && canConnect(s, c.sourceHandle ?? '', t, c.targetHandle ?? '');
  };

  // Colour wires by the kind of signal they carry.
  const styledEdges = useMemo(
    () =>
      edges.map((e): Edge => {
        const kind = findPort(typeOf.get(e.source) ?? '', 'outputs', e.sourceHandle ?? '')?.kind ?? 'audio';
        return { ...e, className: `wire kind-${kind}` };
      }),
    [edges, typeOf],
  );

  const onDrop = (e: DragEvent) => {
    const type = e.dataTransfer.getData(DRAG_TYPE);
    if (!type) return;
    e.preventDefault();
    const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    addModule(type, { x: p.x - 20, y: p.y - 20 });
  };

  return (
    <ReactFlow
      nodes={nodes}
      edges={styledEdges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      isValidConnection={isValidConnection}
      onDrop={onDrop}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_TYPE)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      deleteKeyCode={['Backspace', 'Delete']}
      // Trackpad-first navigation: two-finger scroll pans, pinch (or ctrl/⌘ + wheel) zooms.
      panOnScroll
      zoomOnScroll={false}
      zoomOnPinch
      forceColorMode="dark"
      minZoom={0.1}
      maxZoom={2.5}
      fitView
      fitViewOptions={{ padding: 0.1 }}
    >
      <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
      <Controls />
      <MiniMap pannable zoomable />
    </ReactFlow>
  );
}
