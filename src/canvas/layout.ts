/**
 * Module shapes are laid out from fixed sizes, so port positions and the
 * shape's geometry can be computed without measuring the DOM. The CSS in
 * styles.css uses the same numbers (see the --module-* variables).
 *
 * A module is one box: a header across the full width, then a knob column on
 * the left beside a full-bleed data band. Every input and every parameter is a
 * row in the knob column: [socket][knob]. Inputs sit on the left edge, outputs
 * on the right edge of the data band.
 */
import { getModule } from '../audio/modules';
import { PITCHES } from '../audio/pattern';
import type { EnumParamSpec, ModuleDefinition, NumberParamSpec, PortKind, PortSpec } from '../audio/types';
import { controlParams } from '../audio/util';

export const HEADER_HEIGHT = 26;
export const KNOB_COLUMN = 54;
export const ROW_HEIGHT = 54;
export const ROWS_PADDING = 6;
/** Knob centre, measured from the top of its row. */
export const KNOB_Y = 17;
export const BAND_WIDTH = 210;
export const BAND_MIN_HEIGHT = 112;
export const KEYBOARD_WIDTH = 260;
export const KEYBOARD_HEIGHT = 88;
export const SEQUENCER_WIDTH = 420;
export const SEQUENCER_PADDING = 8;
export const SEQUENCER_ROW_HEIGHT = 12;
/** A macro's picture is wider than other modules', and as tall as what's in it calls for, within limits. */
export const MACRO_BAND_WIDTH = 310;
const MACRO_BAND_HEIGHT = { min: 130, max: 250 };
const SOCKET_BAND = { kind: 'socket', width: 130, height: 54 } as const;
export const PORT_RADIUS = 7;

export type Terminal = 'start' | 'end';

/** A port in the module's own coordinate space. Outputs are wire starts, inputs wire ends. */
export interface PortLayout {
  id: string;
  x: number;
  y: number;
  terminal: Terminal;
  kind: PortKind;
}

export type ControlParam = NumberParamSpec | EnumParamSpec;

/** One row of the knob column: an input, a parameter, or an input and the parameter it drives. */
export interface RowLayout {
  id: string;
  label: string;
  /** Knob centre. */
  y: number;
  /** The socket, if this row takes a cable. */
  port?: PortSpec;
  /** The knob, if this row has something to set. */
  param?: ControlParam;
  /** How far a patched cable moves `param`; shown as the knob's outer ring. */
  depth?: NumberParamSpec;
}

/** What the data band shows, drawn by ui/Viz.tsx, or a module's own UI. */
export type BandKind = 'scope' | 'oscillator' | 'history' | 'filter' | 'level' | 'delay' | 'reverb' | 'output' | 'keyboard' | 'sequencer' | 'arranger' | 'clock' | 'rate' | 'valve' | 'compressor' | 'limiter' | 'crossover' | 'macro' | 'socket';

export interface ModuleLayout {
  width: number;
  height: number;
  rows: RowLayout[];
  ports: Record<string, PortLayout>;
  band: { kind: BandKind; x: number; y: number; width: number; height: number };
}

const BANDS: Record<string, { kind: BandKind; width?: number; height?: number }> = {
  oscillator: { kind: 'oscillator' },
  noise: { kind: 'scope' },
  lfo: { kind: 'history' },
  envelope: { kind: 'history' },
  filter: { kind: 'filter' },
  amp: { kind: 'level' },
  delay: { kind: 'delay' },
  reverb: { kind: 'reverb' },
  output: { kind: 'output' },
  keys: { kind: 'keyboard', width: KEYBOARD_WIDTH, height: KEYBOARD_HEIGHT },
  sequencer: {
    kind: 'sequencer',
    width: SEQUENCER_WIDTH,
    height: SEQUENCER_PADDING * 2 + PITCHES * SEQUENCER_ROW_HEIGHT,
  },
  arranger: { kind: 'arranger', width: SEQUENCER_WIDTH, height: 190 },
  clock: { kind: 'clock' },
  rate: { kind: 'rate' },
  valve: { kind: 'valve' },
  compressor: { kind: 'compressor' },
  limiter: { kind: 'limiter' },
  upward: { kind: 'compressor' },
  crossover: { kind: 'crossover' },
  audioIn: SOCKET_BAND,
  controlIn: SOCKET_BAND,
  notesIn: SOCKET_BAND,
  clockIn: SOCKET_BAND,
  audioOut: SOCKET_BAND,
  notesOut: SOCKET_BAND,
  clockOut: SOCKET_BAND,
};

/**
 * Inputs that don't drive a parameter come first (audio in, notes); then each
 * parameter in the module's own order, on one row with the input that drives
 * it, if any. Depth parameters ride on their input's knob (the outer ring)
 * rather than getting a row of their own.
 */
export function buildRows(def: ModuleDefinition): Omit<RowLayout, 'y'>[] {
  const params = controlParams(def) as ControlParam[];
  const byId = new Map(params.map((p) => [p.id, p]));
  const driver = new Map(def.inputs.filter((p) => p.param && byId.has(p.param)).map((p) => [p.param!, p]));
  const depths = new Set(def.inputs.map((p) => p.depthParam).filter(Boolean));
  const rows: Omit<RowLayout, 'y'>[] = def.inputs
    .filter((port) => !port.outside && (!port.param || !byId.has(port.param)))
    .map((port) => ({ id: port.id, label: port.label, port }));
  for (const param of params) {
    if (depths.has(param.id)) continue;
    const port = driver.get(param.id);
    if (!port || port.outside) {
      rows.push({ id: param.id, label: param.label, param });
      continue;
    }
    const depth = port.depthParam ? byId.get(port.depthParam) : undefined;
    rows.push({ id: port.id, label: port.label, port, param, depth: depth?.type === 'number' ? depth : undefined });
  }
  return rows;
}

export const rowY = (i: number) => HEADER_HEIGHT + ROWS_PADDING + i * ROW_HEIGHT + KNOB_Y;

const cache = new Map<string, ModuleLayout>();

export function getModuleLayout(type: string): ModuleLayout {
  let layout = cache.get(type);
  if (!layout) {
    const def = getModule(type);
    layout = def
      ? computeLayout(def)
      : { width: KNOB_COLUMN + BAND_WIDTH, height: HEADER_HEIGHT + BAND_MIN_HEIGHT, rows: [], ports: {}, band: { kind: 'scope', x: KNOB_COLUMN, y: HEADER_HEIGHT, width: BAND_WIDTH, height: BAND_MIN_HEIGHT } };
    cache.set(type, layout);
  }
  return layout;
}

/** A macro's rows are in the order of its inputs, whatever their kind: that's its designer's to choose. */
export function macroLayout(def: ModuleDefinition, aspect: number): ModuleLayout {
  const order = new Map(def.inputs.map((p, i) => [p.id, i]));
  const rows = buildRows(def).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const height = Math.min(MACRO_BAND_HEIGHT.max, Math.max(MACRO_BAND_HEIGHT.min, MACRO_BAND_WIDTH * aspect));
  return computeLayout(def, { kind: 'macro', width: MACRO_BAND_WIDTH, height: Math.round(height) }, rows);
}

function computeLayout(def: ModuleDefinition, band = BANDS[def.type] ?? { kind: 'scope' as const }, order = buildRows(def)): ModuleLayout {
  const rows = order.map((r, i) => ({ ...r, y: rowY(i) }));
  const bandWidth = band.width ?? BAND_WIDTH;
  // An interface node may have nothing to put in a knob column.
  const column = band.kind === 'socket' && !rows.length ? 0 : KNOB_COLUMN;
  const width = column + bandWidth;
  const height = HEADER_HEIGHT + Math.max(rows.length * ROW_HEIGHT + ROWS_PADDING * 2, band.height ?? BAND_MIN_HEIGHT);

  const ports: Record<string, PortLayout> = {};
  for (const r of rows) if (r.port) ports[r.port.id] = { id: r.port.id, x: 0, y: r.y, terminal: 'end', kind: r.port.kind };
  const bandHeight = height - HEADER_HEIGHT;
  const outputs = def.outputs.filter((p) => !p.outside);
  outputs.forEach((p, j) => {
    const y = HEADER_HEIGHT + (bandHeight * (j + 1)) / (outputs.length + 1);
    ports[p.id] = { id: p.id, x: width, y, terminal: 'start', kind: p.kind };
  });

  return { width, height, rows, ports, band: { kind: band.kind, x: column, y: HEADER_HEIGHT, width: bandWidth, height: bandHeight } };
}
