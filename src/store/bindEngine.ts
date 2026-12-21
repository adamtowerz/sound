import { engine } from '../audio/engine';
import { toAudioGraph, usePatch } from './patch';

/** Keeps the audio engine following the patch and the current selection. */
export function bindEngine(): () => void {
  let lastNodes: unknown = null;
  let lastEdges: unknown = null;

  const update = () => {
    const { nodes, edges } = usePatch.getState();
    if (nodes === lastNodes && edges === lastEdges) return;
    lastNodes = nodes;
    lastEdges = edges;
    engine.sync(toAudioGraph(nodes, edges));
    // Preview only when exactly one node is selected.
    const selected = nodes.filter((n) => n.selected);
    engine.setPreview(selected.length === 1 ? selected[0].id : null);
  };

  update();
  return usePatch.subscribe(update);
}
