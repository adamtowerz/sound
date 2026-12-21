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

export const MODULES: ModuleDefinition[] = [oscillator, noise, lfo, envelope, filter, amp, delay, keys, sequencer, output];

const byType = new Map(MODULES.map((m) => [m.type, m]));

export function getModule(type: string): ModuleDefinition | undefined {
  return byType.get(type);
}
