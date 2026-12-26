/** How groups look: their names and colours, and where their frames and labels go. */
import { Box, EditorAtom, type Editor, type TLShape, type TLShapeId } from 'tldraw';

export interface GroupColor {
  id: string;
  label: string;
  fill: string;
  /** Text on the fill. */
  ink: string;
}

const HUES = [
  'Pink', 'Rose', 'Coral', 'Salmon', 'Orange', 'Apricot', 'Amber',
  'Gold', 'Mustard', 'Olive', 'Lime', 'Green', 'Jade', 'Mint',
  'Turquoise', 'Teal', 'Cyan', 'Cerulean', 'Sky', 'Azure', 'Blue',
  'Periwinkle', 'Indigo', 'Violet', 'Purple', 'Orchid', 'Magenta', 'Fuchsia',
];
const INK = '#14171b';

/** 28 hues, evenly spaced round the wheel. OKLCH keeps them equally bright and saturated to the eye; this is about as saturated as every hue can be on an ordinary screen. */
export const GROUP_COLORS: GroupColor[] = HUES.map((label, i) => ({
  id: label.toLowerCase(),
  label,
  fill: `oklch(0.74 0.115 ${((i * 360) / HUES.length).toFixed(1)})`,
  ink: INK,
}));
export const COLOR_COLUMNS = 7;

/** A group's until it's given one. */
export const NO_COLOR: GroupColor = { id: '', label: 'None', fill: 'oklch(0.63 0.014 250)', ink: INK };
export const MAX_NAME = 32;

// tldraw's groups have no props, so these are kept in `meta`, which is saved and copied with the shape.
export const groupName = (group: TLShape): string => (typeof group.meta.name === 'string' ? group.meta.name : '');
export const groupColor = (group: TLShape): GroupColor => GROUP_COLORS.find((c) => c.id === group.meta.color) ?? NO_COLOR;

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
