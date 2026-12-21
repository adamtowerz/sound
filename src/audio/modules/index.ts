import { withParamInputs } from '../patchable';
import type { ModuleDefinition } from '../types';
import { amp } from './amp';
import { delay } from './delay';
import { envelope } from './envelope';
import { filter } from './filter';
import { keys } from './keys';
import { lfo } from './lfo';
import { noise } from './noise';
import { oscillator } from './oscillator';
import { output } from './output';
import { sequencer } from './sequencer';

/** Every module, with an input for each of its number parameters (see patchable.ts). */
export const MODULES: ModuleDefinition[] = [oscillator, noise, lfo, envelope, filter, amp, delay, keys, sequencer, output].map(withParamInputs);

const byType = new Map(MODULES.map((m) => [m.type, m]));

export function getModule(type: string): ModuleDefinition | undefined {
  return byType.get(type);
}
