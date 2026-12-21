import type { ModuleDefinition } from '../types';

/**
 * An on-screen / computer keyboard. It has no audio of its own: the UI sends
 * note events through the engine, which routes them along its `notes` edges.
 * Sequencers will be modules of the same shape that emit on a clock.
 */
export const keys: ModuleDefinition = {
  type: 'keys',
  label: 'Keys',
  category: 'control',
  description: 'Play notes with the mouse, or the A–K row of your keyboard while selected.',
  inputs: [],
  outputs: [{ id: 'notes', label: 'Notes', kind: 'note' }],
  params: [{ id: 'octave', label: 'Octave', type: 'enum', options: ['1', '2', '3', '4', '5', '6'], default: '3' }],
  create() {
    return { inputs: {}, outputs: {}, setParam() {}, dispose() {} };
  },
};
