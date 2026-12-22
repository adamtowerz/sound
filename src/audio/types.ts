/**
 * Core contracts between the graph (what the user edits) and the audio engine
 * (what actually makes sound). Nothing in this file depends on React.
 */

import type { Range } from './dsp/pitch';

/**
 * - `audio`: a Web Audio signal. Used both for sound and for modulation
 *   (CV-style), so an LFO output can be wired into a filter's cutoff input.
 * - `note`: discrete note events (note on/off), the seed of the
 *   sequencing layer. Keyboards and sequencers emit these; oscillators and
 *   envelopes consume them.
 * - `trigger`: instantaneous timing events (clock ticks, resets, end of a
 *   loop). Clocks emit these; sequencers step on them.
 */
export type PortKind = 'audio' | 'note' | 'trigger';

export interface PortSpec {
  id: string;
  label: string;
  kind: PortKind;
  /** Audio inputs that modulate a parameter rather than carry sound. */
  modulation?: boolean;
  /**
   * The parameter set by this input's knob. An input and its parameter are
   * drawn as one row: the knob is the manual setting, and a patched cable acts
   * on top of it.
   */
  param?: string;
  /** For modulation inputs: the parameter scaling how far the cable moves `param`. */
  depthParam?: string;
  /**
   * Units of `depthParam`: `param` (default) means the parameter's own units,
   * e.g. Hz of cutoff swing; `range` means a fraction of its min–max range.
   */
  depthUnit?: 'param' | 'range';
  /** On a macro's interface nodes: the side facing out of the macro, which has no socket on the canvas. */
  outside?: boolean;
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
  /** Whole numbers only, e.g. a count of steps. */
  integer?: boolean;
}

export interface EnumParamSpec {
  id: string;
  label: string;
  type: 'enum';
  options: readonly string[];
  default: string;
}

/**
 * Structured state saved with the module but edited by its own UI rather than
 * a generic control, e.g. a sequencer's pattern. Encoded as a string.
 */
export interface DataParamSpec {
  id: string;
  type: 'data';
  default: string;
}

export type ParamSpec = NumberParamSpec | EnumParamSpec | DataParamSpec;
export type ParamValue = number | string;
export type ParamValues = Record<string, ParamValue>;

/** Times are in AudioContext seconds, so events can be scheduled ahead. */
export type NoteEvent =
  | { type: 'noteOn'; note: number; velocity: number; time: number }
  | { type: 'noteOff'; note: number; time: number };

/**
 * What travels on `trigger` wires: ticks (`trigger`), and resets, which
 * share the cable so one wire from a Clock carries both "step" and "start
 * over". A reset isn't a tick; it comes just before the tick it lines up with.
 * `stop` says no more ticks are coming for now (the Clock stopped, or an
 * Arranger or Valve is sending them elsewhere), so held notes can be let go.
 */
export interface TriggerEvent {
  type: 'trigger' | 'reset' | 'stop';
  time: number;
}

/** What travels along `note` and `trigger` wires. Times are AudioContext seconds. */
export type ModuleEvent = NoteEvent | TriggerEvent;

/** A live module: the Web Audio nodes behind one node on the canvas. */
export interface ModuleInstance {
  /** Audio inputs, keyed by port id. */
  inputs: Record<string, AudioNode>;
  /** Audio outputs, keyed by port id. */
  outputs: Record<string, AudioNode>;
  /** What the module's meters and solo listen to; its first audio output unless given. */
  monitor?: AudioNode;
  setParam(id: string, value: ParamValue): void;
  /** Receives events arriving on `note` and `trigger` inputs. */
  onEvent?(port: string, event: ModuleEvent): void;
  /** Told which inputs have a wire attached, whenever that changes. */
  setPatched?(inputs: ReadonlySet<string>): void;
  /** Transient commands from the UI that aren't saved, e.g. play/stop. */
  command?(name: string): void;
  /** For sources with a pitch: where it's been since the audio time `since` (0: just now). */
  getPitch?(since: number): PitchReading;
  /** Live state for the UI to display, e.g. the current step. */
  getStatus?(): ModuleStatus;
  /**
   * AudioParams behind number parameters, by parameter id. Patched parameter
   * inputs connect straight into these; parameters without one are modulated
   * at control rate through setParam instead.
   */
  audioParams?: Record<string, AudioParam>;
  dispose(): void;
}

export interface PitchReading {
  /** Each voice's pitch in each step (see dsp/pitch.ts), oldest first. */
  steps: Range[][];
  /** The audio time they run up to: the `since` to ask from next. */
  until: number;
}

export interface ModuleStatus {
  playing?: boolean;
  step?: number;
  /** Live values of parameters driven from outside, e.g. frequency set by notes. */
  values?: Record<string, number>;
}

export interface ModuleContext {
  ctx: AudioContext;
  /** Where the Output module sends its signal. */
  destination: AudioNode;
  /** Sends an event out of one of this module's `note` or `trigger` outputs. */
  emit(port: string, event: ModuleEvent): void;
}

export type ModuleCategory = 'source' | 'modulator' | 'processor' | 'control' | 'output' | 'interface';

export interface ModuleDefinition {
  type: string;
  label: string;
  category: ModuleCategory;
  description: string;
  inputs: PortSpec[];
  outputs: PortSpec[];
  params: ParamSpec[];
  /**
   * What each output carries while the module is disabled: the input (by port
   * id) passed straight through to it. Outputs not listed go quiet: 0 for
   * audio and modulation, no events for notes and triggers.
   */
  bypass?: Record<string, string>;
  create(mc: ModuleContext, params: ParamValues): ModuleInstance;
}
