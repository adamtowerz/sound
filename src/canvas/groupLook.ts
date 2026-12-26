/** How groups look: their names and colours, and where their frames and labels go. */
import { Box, EditorAtom, type Editor, type TLShape, type TLShapeId } from 'tldraw';

export interface GroupColor {
  id: string;
  label: string;
  fill: string;
  /** Text on the fill. */
  ink: string;
}

// Muted, and clear of the hues that mean something here: the selection's blue, warning amber and clipping red.
const HUES: [name: string, hue: number, chroma: number][] = [
  ['Grey', 250, 0.12],
  ['Rose', 5, 1],
  ['Orange', 58, 1],
  ['Green', 140, 1],
  ['Teal', 192, 0.8],
  ['Indigo', 272, 1],
  ['Violet', 318, 1],
];
const TONES: [name: string, lightness: number, chroma: number][] = [
  ['Pale', 0.87, 0.06],
  ['Light', 0.76, 0.1],
  ['Medium', 0.63, 0.12],
  ['Deep', 0.47, 0.1],
];

/** 28 colours: a row for each tone, a column for each hue. */
export const GROUP_COLORS: GroupColor[] = TONES.flatMap(([tone, lightness, strength]) =>
  HUES.map(([name, hue, chroma]) => ({
    id: `${name}-${tone}`.toLowerCase(),
    label: `${tone} ${name.toLowerCase()}`,
    fill: `oklch(${lightness} ${(strength * chroma).toFixed(3)} ${hue})`,
    ink: lightness > 0.6 ? '#14171b' : '#f2f4f6',
  })),
);
export const COLOR_COLUMNS = HUES.length;

const DEFAULT_COLOR = GROUP_COLORS.find((c) => c.id === 'grey-medium')!;
export const MAX_NAME = 32;

// tldraw's groups have no props, so these are kept in `meta`, which is saved and copied with the shape.
export const groupName = (group: TLShape): string => (typeof group.meta.name === 'string' ? group.meta.name : '');
export const groupColor = (group: TLShape): GroupColor => GROUP_COLORS.find((c) => c.id === group.meta.color) ?? DEFAULT_COLOR;

/** The group whose name and colour are being edited. */
export const editedGroup = new EditorAtom<TLShapeId | null>('edited group', () => null);

export const isGroup = (shape: TLShape | undefined): shape is TLShape<'group'> => shape?.type === 'group';

const FRAME_GAP = 14;

/** How far a group's frame stands off what's in it: further for each group nested inside, so their frames don't coincide. */
export function frameMargin(editor: Editor, group: TLShapeId): number {
  const nested = (id: TLShapeId): number =>
    editor.getSortedChildIdsForParent(id).reduce((most, child) => (isGroup(editor.getShape(child)) ? Math.max(most, 1 + nested(child)) : most), 0);
  return FRAME_GAP * (1 + nested(group));
}

/** The frame, in the group's own space. */
export function frameBox(editor: Editor, group: TLShapeId): Box {
  const { x, y, w, h } = editor.getShapeGeometry(group).bounds;
  const margin = frameMargin(editor, group);
  return new Box(x - margin, y - margin, w + margin * 2, h + margin * 2);
}

export const LABEL_HEIGHT = 20;
const LABEL_GAP = 3;

export interface LabelSpot {
  id: string;
  /** The top left of its frame, on screen. */
  x: number;
  y: number;
  width: number;
  /** How many groups it's in. */
  depth: number;
}

/**
 * Where the top of each label goes, on screen: just above its frame. Labels
 * stay the same size while frames shrink, so zoomed out they'd pile up; one that
 * would cover another goes above it instead, outer groups above inner ones.
 */
export function placeLabels(spots: LabelSpot[]): Map<string, number> {
  const placed: { x: number; top: number; width: number }[] = [];
  const tops = new Map<string, number>();
  for (const spot of [...spots].sort((a, b) => b.depth - a.depth || b.y - a.y || a.x - b.x || (a.id < b.id ? -1 : 1))) {
    let top = spot.y - LABEL_GAP - LABEL_HEIGHT;
    // From the lowest up, so moving clear of one can only run into those above it.
    for (const other of placed.sort((a, b) => b.top - a.top)) {
      const beside = spot.x >= other.x + other.width || other.x >= spot.x + spot.width;
      if (!beside && top < other.top + LABEL_HEIGHT && other.top < top + LABEL_HEIGHT) top = other.top - LABEL_GAP - LABEL_HEIGHT;
    }
    placed.push({ x: spot.x, top, width: spot.width });
    tops.set(spot.id, top);
  }
  return tops;
}
