import { react, type Editor } from 'tldraw';
import { engine } from '../audio/engine';
import type { AudioGraph } from '../audio/graph';
import { getWireBindings } from './WireBindingUtil';

/** The patch as the audio engine sees it: modules, and wires attached at both ends. */
export function getAudioGraph(editor: Editor): AudioGraph {
  const graph: AudioGraph = { nodes: [], edges: [] };
  for (const shape of editor.getCurrentPageShapes()) {
    if (editor.isShapeOfType(shape, 'module')) {
      graph.nodes.push({ id: shape.id, type: shape.props.moduleType, params: shape.props.params });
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

/**
 * Keeps the audio engine following the document and the selection. tldraw's
 * reactive store re-runs this whenever anything it reads changes; the engine
 * only touches Web Audio for real differences.
 */
export function syncEngine(editor: Editor): () => void {
  return react('sync audio engine', () => {
    engine.sync(getAudioGraph(editor));
    // Preview (solo) only when exactly one module is selected.
    const only = editor.getOnlySelectedShape();
    engine.setPreview(only && editor.isShapeOfType(only, 'module') ? only.id : null);
  });
}
