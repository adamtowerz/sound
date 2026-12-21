import type { Edge } from '@xyflow/react';
import { getModule } from '../audio/modules';
import type { ParamValues } from '../audio/types';
import { defaultParams } from '../audio/util';
import type { ModuleNode } from './patch';

/** A small subtractive mono synth, so a first visit makes sound straight away. */
export function demoPatch(): { nodes: ModuleNode[]; edges: Edge[] } {
  const node = (id: string, type: string, x: number, y: number, params: ParamValues = {}): ModuleNode => ({
    id,
    type,
    position: { x, y },
    data: { params: { ...defaultParams(getModule(type)!), ...params } },
  });
  const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): Edge => ({
    id: `${source}.${sourceHandle}-${target}.${targetHandle}`,
    source,
    sourceHandle,
    target,
    targetHandle,
  });

  return {
    nodes: [
      node('keys', 'keys', -40, 260),
      node('osc', 'oscillator', 300, 0),
      node('lfo', 'lfo', 300, 380, { rate: 0.5, depth: 0.6 }),
      node('env', 'envelope', 640, 380),
      node('filter', 'filter', 640, 0, { cutoff: 900, resonance: 6, modDepth: 600 }),
      node('amp', 'amp', 980, 120, { level: 0 }),
      node('out', 'output', 1280, 160),
    ],
    edges: [
      edge('keys', 'notes', 'osc', 'pitch'),
      edge('keys', 'notes', 'env', 'gate'),
      edge('osc', 'out', 'filter', 'in'),
      edge('lfo', 'out', 'filter', 'cutoff'),
      edge('filter', 'out', 'amp', 'in'),
      edge('env', 'out', 'amp', 'cv'),
      edge('amp', 'out', 'out', 'in'),
    ],
  };
}
