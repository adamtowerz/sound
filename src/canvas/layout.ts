/**
 * Module shapes are laid out from fixed row heights, so port positions and the
 * shape's geometry can be computed without measuring the DOM. The CSS in
 * styles.css uses the same numbers (see the --module-* variables).
 */
import { getModule } from '../audio/modules';
import type { ModuleDefinition, PortKind } from '../audio/types';

export const MODULE_WIDTH = 240;
export const HEADER_HEIGHT = 34;
export const PORT_ROW_HEIGHT = 22;
export const PORTS_PADDING = 4;
export const KEYBOARD_HEIGHT = 72;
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

export interface ModuleLayout {
  height: number;
  ports: Record<string, PortLayout>;
  hasKeyboard: boolean;
  hasScope: boolean;
}

const cache = new Map<string, ModuleLayout>();

export function getModuleLayout(type: string): ModuleLayout {
  let layout = cache.get(type);
  if (!layout) {
    const def = getModule(type);
    layout = def ? computeLayout(def) : { height: HEADER_HEIGHT, ports: {}, hasKeyboard: false, hasScope: false };
    cache.set(type, layout);
  }
  return layout;
}

function computeLayout(def: ModuleDefinition): ModuleLayout {
  const rows = Math.max(def.inputs.length, def.outputs.length);
  const ports: Record<string, PortLayout> = {};
  const rowY = (i: number) => HEADER_HEIGHT + PORTS_PADDING + i * PORT_ROW_HEIGHT + PORT_ROW_HEIGHT / 2;
  def.inputs.forEach((p, i) => (ports[p.id] = { id: p.id, x: 0, y: rowY(i), terminal: 'end', kind: p.kind }));
  def.outputs.forEach((p, i) => (ports[p.id] = { id: p.id, x: MODULE_WIDTH, y: rowY(i), terminal: 'start', kind: p.kind }));

  const hasKeyboard = def.type === 'keys';
  const hasScope = def.category === 'output' || def.outputs.some((p) => p.kind === 'audio');
  const height =
    HEADER_HEIGHT +
    (rows ? rows * PORT_ROW_HEIGHT + PORTS_PADDING * 2 : 0) +
    (hasKeyboard ? KEYBOARD_HEIGHT : 0) +
    (def.params.length ? def.params.length * PARAM_ROW_HEIGHT + PARAMS_PADDING * 2 : 0) +
    (hasScope ? SCOPE_HEIGHT : 0);

  return { height, ports, hasKeyboard, hasScope };
}
