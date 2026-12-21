/**
 * Module shapes are laid out from fixed row heights, so port positions and the
 * shape's geometry can be computed without measuring the DOM. The CSS in
 * styles.css uses the same numbers (see the --module-* variables).
 */
import { getModule } from '../audio/modules';
import { PITCHES } from '../audio/pattern';
import type { ModuleDefinition, PortKind } from '../audio/types';
import { controlParams } from '../audio/util';

export const MODULE_WIDTH = 240;
export const SEQUENCER_WIDTH = 420;
export const HEADER_HEIGHT = 34;
export const PORT_ROW_HEIGHT = 22;
export const PORTS_PADDING = 4;
export const KEYBOARD_HEIGHT = 72;
export const SEQUENCER_PADDING = 8;
export const SEQUENCER_TRANSPORT_HEIGHT = 30;
export const SEQUENCER_ROW_HEIGHT = 12;
export const PARAM_ROW_HEIGHT = 26;
export const PARAMS_PADDING = 8;
export const SCOPE_HEIGHT = 66;
export const PORT_RADIUS = 6;

export type Terminal = 'start' | 'end';

/** A port in the module's own coordinate space. Outputs are wire starts, inputs wire ends. */
export interface PortLayout {
  id: string;
  x: number;
  y: number;
  terminal: Terminal;
  kind: PortKind;
}

/** A section between the ports and the parameters, drawn by the module's own UI. */
export type ModuleBody = 'keyboard' | 'sequencer' | null;

export interface ModuleLayout {
  width: number;
  height: number;
  ports: Record<string, PortLayout>;
  body: ModuleBody;
  hasScope: boolean;
}

const BODIES: Record<string, { body: ModuleBody; height: number; width?: number }> = {
  keys: { body: 'keyboard', height: KEYBOARD_HEIGHT },
  sequencer: {
    body: 'sequencer',
    height: SEQUENCER_PADDING * 2 + SEQUENCER_TRANSPORT_HEIGHT + PITCHES * SEQUENCER_ROW_HEIGHT,
    width: SEQUENCER_WIDTH,
  },
};

const cache = new Map<string, ModuleLayout>();

export function getModuleLayout(type: string): ModuleLayout {
  let layout = cache.get(type);
  if (!layout) {
    const def = getModule(type);
    layout = def
      ? computeLayout(def)
      : { width: MODULE_WIDTH, height: HEADER_HEIGHT, ports: {}, body: null, hasScope: false };
    cache.set(type, layout);
  }
  return layout;
}

function computeLayout(def: ModuleDefinition): ModuleLayout {
  const rows = Math.max(def.inputs.length, def.outputs.length);
  const body = BODIES[def.type];
  const width = body?.width ?? MODULE_WIDTH;
  const params = controlParams(def).length;
  const ports: Record<string, PortLayout> = {};
  const rowY = (i: number) => HEADER_HEIGHT + PORTS_PADDING + i * PORT_ROW_HEIGHT + PORT_ROW_HEIGHT / 2;
  def.inputs.forEach((p, i) => (ports[p.id] = { id: p.id, x: 0, y: rowY(i), terminal: 'end', kind: p.kind }));
  def.outputs.forEach((p, i) => (ports[p.id] = { id: p.id, x: width, y: rowY(i), terminal: 'start', kind: p.kind }));

  const hasScope = def.category === 'output' || def.outputs.some((p) => p.kind === 'audio');
  const height =
    HEADER_HEIGHT +
    (rows ? rows * PORT_ROW_HEIGHT + PORTS_PADDING * 2 : 0) +
    (body?.height ?? 0) +
    (params ? params * PARAM_ROW_HEIGHT + PARAMS_PADDING * 2 : 0) +
    (hasScope ? SCOPE_HEIGHT : 0);

  return { width, height, ports, body: body?.body ?? null, hasScope };
}
