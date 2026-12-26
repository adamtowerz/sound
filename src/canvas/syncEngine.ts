import { computed, react, type Editor } from 'tldraw';
import { compile, type Patch } from '../audio/compile';
import { engine } from '../audio/engine';
import type { AudioGraph } from '../audio/graph';
import { groupMembers, isMacro, patchOf } from './macros';
import { getWireBindings } from './WireBindingUtil';

/** The patch as the audio engine sees it: modules, and wires attached at both ends, with macros compiled into their parts. */
export function getAudioGraph(editor: Editor): AudioGraph {
  const shapes = editor.getCurrentPageShapes();
  const patch: Patch = { nodes: [], edges: [], groups: groupMembers(shapes) };
  for (const shape of shapes) {
    if (editor.isShapeOfType(shape, 'module')) {
      const { moduleType, params, disabled } = shape.props;
      patch.nodes.push({ id: shape.id, type: moduleType, params, disabled, patch: isMacro(shape) ? patchOf(shape.props.macro) : undefined });
    } else if (editor.isShapeOfType(shape, 'wire')) {
      const { start, end } = getWireBindings(editor, shape.id);
      if (!start || !end) continue;
      patch.edges.push({
        source: start.toId,
        sourceHandle: start.props.portId,
        target: end.toId,
        targetHandle: end.props.portId,
      });
    }
  }
  return compile(patch);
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
    }) &&
    JSON.stringify(a.monitors) === JSON.stringify(b.monitors)
  );
}

/**
 * Keeps the audio engine following the document. tldraw's reactive store
 * re-runs this whenever anything it reads changes; the engine only touches Web
 * Audio for real differences. Open macros save into the document, so they're
 * covered too.
 */
export function syncEngine(editor: Editor): () => void {
  // Moving modules around changes the document but not the patch.
  const graph = computed('audio graph', () => getAudioGraph(editor), { isEqual: (a, b) => sameGraph(a as AudioGraph, b as AudioGraph) });
  return react('sync audio engine', () => engine.sync(graph.get()));
}
