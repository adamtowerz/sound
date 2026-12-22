import { withParamInputs } from '../patchable';
import type { ModuleDefinition } from '../types';
import { amp } from './amp';
import { arranger } from './arranger';
import { clock } from './clock';
import { compressor } from './compressor';
import { crossover } from './crossover';
import { delay } from './delay';
import { envelope } from './envelope';
import { filter } from './filter';
import { INTERFACE, macroOut } from './interface';
import { keys } from './keys';
import { lfo } from './lfo';
import { limiter } from './limiter';
import { noise } from './noise';
import { oscillator } from './oscillator';
import { output } from './output';
import { rate } from './rate';
import { reverb } from './reverb';
import { sequencer } from './sequencer';
import { upward } from './upward';
import { valve } from './valve';

/** Every module, with an input for each of its number parameters (see patchable.ts). */
export const MODULES: ModuleDefinition[] = [oscillator, noise, lfo, envelope, filter, amp, delay, reverb, compressor, upward, limiter, crossover, clock, rate, valve, keys, sequencer, arranger, output].map(withParamInputs);

/** The nodes a macro's interface is made of. Only offered inside a macro. */
export const INTERFACE_MODULES: ModuleDefinition[] = INTERFACE.map(withParamInputs);

const byType = new Map([...MODULES, ...INTERFACE_MODULES, macroOut].map((m) => [m.type, m]));

export function getModule(type: string): ModuleDefinition | undefined {
  return byType.get(type);
}
