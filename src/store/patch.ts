import { addEdge, type Connection, type Edge, type EdgeChangeset, type Node, type NodeChangeset } from '@xyflow/react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AudioGraph } from '../audio/graph';
import { getModule } from '../audio/modules';
import type { ParamValue, ParamValues } from '../audio/types';
import { defaultParams } from '../audio/util';
import { demoPatch } from './demoPatch';

export type ModuleNodeData = { params: ParamValues };
/** A canvas node. Its React Flow `type` is the module type, e.g. "filter". */
export type ModuleNode = Node<ModuleNodeData>;

interface PatchState {
  nodes: ModuleNode[];
  edges: Edge[];
  onNodesChange(changes: NodeChangeset<ModuleNode>): void;
  onEdgesChange(changes: EdgeChangeset<Edge>): void;
  onConnect(connection: Connection): void;
  addModule(type: string, position: { x: number; y: number }): void;
  setParam(nodeId: string, param: string, value: ParamValue): void;
  loadPatch(patch: { nodes: ModuleNode[]; edges: Edge[] }): void;
}

export const usePatch = create<PatchState>()(
  persist(
    (set, get) => ({
      ...demoPatch(),
      onNodesChange(changes) {
        set({ nodes: changes.applyTo(get().nodes) });
      },
      onEdgesChange(changes) {
        set({ edges: changes.applyTo(get().edges) });
      },
      onConnect(connection) {
        set({ edges: addEdge(connection, get().edges) });
      },
      addModule(type, position) {
        const def = getModule(type);
        if (!def) return;
        const node: ModuleNode = {
          id: `${type}-${crypto.randomUUID().slice(0, 8)}`,
          type,
          position,
          data: { params: defaultParams(def) },
          selected: true,
        };
        set({ nodes: [...get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), node] });
      },
      setParam(nodeId, param, value) {
        set({
          nodes: get().nodes.map((n) =>
            n.id === nodeId ? { ...n, data: { ...n.data, params: { ...n.data.params, [param]: value } } } : n,
          ),
        });
      },
      loadPatch(patch) {
        set(patch);
      },
    }),
    {
      name: 'sound.patch',
      version: 1,
      partialize: ({ nodes, edges }) => ({ nodes, edges }),
    },
  ),
);

/** The part of the patch the audio engine cares about. */
export function toAudioGraph(nodes: ModuleNode[], edges: Edge[]): AudioGraph {
  return {
    nodes: nodes.map((n) => ({ id: n.id, type: n.type ?? '', params: n.data.params })),
    edges: edges.map((e) => ({
      source: e.source,
      sourceHandle: e.sourceHandle ?? '',
      target: e.target,
      targetHandle: e.targetHandle ?? '',
    })),
  };
}
