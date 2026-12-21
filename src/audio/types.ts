/**
 * Core contracts between the graph (what the user edits) and the audio engine
 * (what actually makes sound). Nothing in this file depends on React.
 */

/**
 * - `audio`: a Web Audio signal. Used both for sound and for modulation
 *   (CV-style), so an LFO output can be wired into a filter's cutoff input.
 * - `note`: discrete note events (note on/off), the seed of the
 *   sequencing layer. Keyboards and sequencers emit these; oscillators and
 *   envelopes consume them.
 */
export type PortKind = 'audio' | 'note';

export interface PortSpec {
  id: string;
  label: string;
  kind: PortKind;
  /** Audio inputs that modulate a parameter rather than carry sound. */
  modulation?: boolean;
}

export interface NumberParamSpec {
  id: string;
  label: string;
  type: 'number';
  min: number;
  max: number;
  default: number;
  /** `log` for perceptual quantities such as frequency and time. */
  scale?: 'linear' | 'log';
  unit?: string;
}

export interface EnumParamSpec {
  id: string;
  label: string;
  type: 'enum';
  options: readonly string[];
  default: string;
}

export type ParamSpec = NumberParamSpec | EnumParamSpec;
export type ParamValue = number | string;
export type ParamValues = Record<string, ParamValue>;

/** Times are in AudioContext seconds, so events can be scheduled ahead. */
export type NoteEvent =
  | { type: 'noteOn'; note: number; velocity: number; time: number }
  | { type: 'noteOff'; note: number; time: number };

/** A live module: the Web Audio nodes behind one node on the canvas. */
export interface ModuleInstance {
  /** Audio inputs, keyed by port id. */
  inputs: Record<string, AudioNode>;
  /** Audio outputs, keyed by port id. */
  outputs: Record<string, AudioNode>;
  setParam(id: string, value: ParamValue): void;
  /** Receives events arriving on `note` inputs. */
  onEvent?(port: string, event: NoteEvent): void;
  dispose(): void;
}

export interface ModuleContext {
  ctx: AudioContext;
  /** Where the Output module sends its signal. */
  destination: AudioNode;
  /** Sends an event out of one of this module's `note` outputs. */
  emit(port: string, event: NoteEvent): void;
}

export type ModuleCategory = 'source' | 'modulator' | 'processor' | 'control' | 'output';

export interface ModuleDefinition {
  type: string;
  label: string;
  category: ModuleCategory;
  description: string;
  inputs: PortSpec[];
  outputs: PortSpec[];
  params: ParamSpec[];
  create(mc: ModuleContext, params: ParamValues): ModuleInstance;
}
