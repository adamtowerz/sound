import { computed, react, type Editor } from 'tldraw';
import { engine } from '../audio/engine';
import type { AudioGraph } from '../audio/graph';
import { getWireBindings } from './WireBindingUtil';

/** The patch as the audio engine sees it: modules, and wires attached at both ends. */
export function getAudioGraph(editor: Editor): AudioGraph {
  const graph: AudioGraph = { nodes: [], edges: [] };
  for (const shape of editor.getCurrentPageShapes()) {
    if (editor.isShapeOfType(shape, 'module')) {
      graph.nodes.push({ id: shape.id, type: shape.props.moduleType, params: shape.props.params, disabled: !!shape.props.disabled });
    } else if (editor.isShapeOfType(shape, 'wire')) {
      const { start, end } = getWireBindings(editor, shape.id);
      if (!start || !end) continue;
      graph.edges.push({
        source: start.toId,
        sourceHandle: start.props.portId,
        target: end.toId,
        targetHandle: end.props.portId,
      });
    }
  }
  return graph;
}

function sameGraph(a: AudioGraph, b: AudioGraph): boolean {
  return (
    a.nodes.length === b.nodes.length &&
    a.edges.length === b.edges.length &&
    // Params objects are immutable, so an unchanged module keeps the same one.
    a.nodes.every((n, i) => n.id === b.nodes[i].id && n.type === b.nodes[i].type && n.params === b.nodes[i].params && n.disabled === b.nodes[i].disabled) &&
    a.edges.every((e, i) => {
      const o = b.edges[i];
      return e.source === o.source && e.sourceHandle === o.sourceHandle && e.target === o.target && e.targetHandle === o.targetHandle;
    })
  );
}

/**
 * Keeps the audio engine following the document and the selection. tldraw's
 * reactive store re-runs this whenever anything it reads changes; the engine
 * only touches Web Audio for real differences.
 */
export function syncEngine(editor: Editor): () => void {
  // Moving modules around changes the document but not the patch.
  const graph = computed('audio graph', () => getAudioGraph(editor), { isEqual: (a, b) => sameGraph(a as AudioGraph, b as AudioGraph) });
  return react('sync audio engine', () => {
    engine.sync(graph.get());
    // Preview (solo) only when exactly one module is selected.
    const only = editor.getOnlySelectedShape();
    engine.setPreview(only && editor.isShapeOfType(only, 'module') ? only.id : null);
  });
}
