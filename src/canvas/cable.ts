/**
 * The path a cable takes: smooth cubic segments between anchors (its two ports,
 * and a slot in each clip it runs through), sharing a direction at each anchor
 * so it never kinks. No tldraw or React in here, so it's unit tested directly.
 */
export interface Point {
  x: number;
  y: number;
}

/** A point the cable passes through, and the unit direction it's heading in there. */
export interface Anchor extends Point {
  dx: number;
  dy: number;
  /** Held by a clip, which keeps the cable to that direction well past its edges. */
  held?: boolean;
}

/** Cubic bezier: start, two control points, end. */
export type Segment = [Point, Point, Point, Point];

/** Which way a clip's cables run through it. */
export type ClipAxis = 'horizontal' | 'vertical';

/** Space between cables in a clip. */
export const CLIP_PITCH = 5;

/** Horizontal-tangent bezier, so cables leave outputs rightwards and enter inputs from the left. */
function portToPort(a: Point, b: Point): Segment {
  const dx = b.x - a.x;
  const reach = Math.max(30, dx > 0 ? dx / 3 : Math.min(120, -dx + 30));
  return [a, { x: a.x + reach, y: a.y }, { x: b.x - reach, y: b.y }, b];
}

/**
 * How far a clip carries a cable's direction, at least. Any shorter and a cable
 * coming from the side bends at the clip's edge, and seems to run across it.
 * How soon a curve bends goes by distance / reach², hence the square root:
 * enough to straighten far cables without giving them huge loops.
 */
const hold = (distance: number) => 6 * Math.sqrt(distance);

function between(a: Anchor, b: Anchor): Segment {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  /** How far to follow an anchor's direction before bending; doubling back needs a loop, but a small one. */
  const distance = Math.hypot(vx, vy);
  const reach = (d: Anchor) => {
    const least = Math.min(d.held ? hold(distance) : 14, distance / 2);
    const along = vx * d.dx + vy * d.dy;
    return Math.max(least, along > 0 ? along * 0.5 : Math.min(80, -along * 0.5 + 24));
  };
  const ra = reach(a);
  const rb = reach(b);
  return [a, { x: a.x + a.dx * ra, y: a.y + a.dy * ra }, { x: b.x - b.dx * rb, y: b.y - b.dy * rb }, b];
}

export function cableSegments(anchors: Anchor[]): Segment[] {
  // Only from port to port: a single leg to or from a clip has to follow the clip.
  if (anchors.length === 2 && !anchors.some((a) => a.held)) return [portToPort(anchors[0], anchors[1])];
  return anchors.slice(1).map((b, i) => between(anchors[i], b));
}

export function cablePath(segments: Segment[]): string {
  const p = ({ x, y }: Point) => `${x} ${y}`;
  return `M ${p(segments[0][0])} ${segments.map(([, c1, c2, end]) => `C ${p(c1)} ${p(c2)} ${p(end)}`).join(' ')}`;
}

export function pointOn([a, b, c, d]: Segment, t: number): Point {
  const u = 1 - t;
  const mix = (k: 'x' | 'y') => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
  return { x: mix('x'), y: mix('y') };
}

const SAMPLES = 24;

/** Where a cable comes nearest to a point: which segment, the spot, its heading there, and how far off. */
export function nearestOn(segments: Segment[], to: Point) {
  let best = { segment: 0, point: segments[0][0], heading: { x: 1, y: 0 }, distance: Infinity };
  segments.forEach((s, segment) => {
    for (let i = 0; i <= SAMPLES; i++) {
      const point = pointOn(s, i / SAMPLES);
      const distance = Math.hypot(point.x - to.x, point.y - to.y);
      if (distance >= best.distance) continue;
      const from = pointOn(s, Math.max(0, i - 1) / SAMPLES);
      const next = pointOn(s, Math.min(SAMPLES, i + 1) / SAMPLES);
      best = { segment, point, heading: { x: next.x - from.x, y: next.y - from.y }, distance };
    }
  });
  return best;
}

/** One cable through a clip: where it's come from and where it ends up. */
export interface Member {
  id: string;
  source: Point;
  destination: Point;
}

/**
 * The order cables sit in a clip: top to bottom through a horizontal clip, left
 * to right through a vertical one. Sorting by destination means cables peel off
 * in turn as the bundle fans out, rather than crossing each other.
 */
export function slotOrder(members: Member[], clip: Point, axis: ClipAxis): string[] {
  const byHeight = [...members].sort(
    (a, b) => a.destination.y - b.destination.y || a.destination.x - b.destination.x || a.source.y - b.source.y || (a.id < b.id ? -1 : 1),
  );
  const ids = byHeight.map((m) => m.id);
  if (axis === 'horizontal') return ids;
  // Through a vertical clip, the side they leave on has to turn off first:
  // that's the highest destination when running down, the lowest running up.
  const sum = (f: (m: Member) => number) => members.reduce((s, m) => s + f(m), 0);
  const down = sum((m) => m.destination.y - m.source.y) >= 0;
  const right = sum((m) => m.destination.x - clip.x) >= 0;
  return down === right ? ids.reverse() : ids;
}

/** A cable's way past a clip: the points it joins either side of it. */
export interface Pass {
  previous: Point;
  next: Point;
}

/** The way a clip's cables run through it as a whole: 1 is right or down, -1 left or up. */
export function clipFlow(passes: Pass[], axis: ClipAxis): 1 | -1 {
  const k = axis === 'horizontal' ? 'x' : 'y';
  return passes.reduce((sum, { previous, next }) => sum + next[k] - previous[k], 0) >= 0 ? 1 : -1;
}

/**
 * The anchor for slot `index` of `count`. Cables go the clip's way (`flow`),
 * so they all enter at one side and leave at the other. Only one that mostly
 * runs back the other way, like feedback, goes through in reverse.
 */
export function slotAnchor(clip: Point, axis: ClipAxis, index: number, count: number, { previous, next }: Pass, flow: 1 | -1): Anchor {
  const offset = (index - (count - 1) / 2) * CLIP_PITCH;
  const [x, y] = [next.x - previous.x, next.y - previous.y];
  const [along, across] = axis === 'horizontal' ? [x, y] : [y, x];
  const way = along * flow < 0 && Math.abs(along) > Math.abs(across) ? -flow : flow;
  return axis === 'horizontal' ? { x: clip.x, y: clip.y + offset, dx: way, dy: 0, held: true } : { x: clip.x + offset, y: clip.y, dx: 0, dy: way, held: true };
}

/** Space between cables in a ribbon: snug, but still separate lines. */
export const RIBBON_PITCH = 3.4;

/** How far from their port the cables of a ribbon close up. */
const GATHER = 28;

/**
 * A cable's path between a clip and a port it shares with others from that clip.
 * They run side by side until just outside the port and only then close onto
 * it, so they read as a ribbon rather than a long wedge. `index` is the cable's
 * place among the `count` sharing the port, in the clip's order.
 */
export function ribbonSegments(port: Anchor, end: 'source' | 'destination', clip: Anchor, index: number, count: number): Segment[] {
  // Keep each cable on the same side of the ribbon as it turns: cables always
  // pass a port heading right, but may run through the clip any way.
  const side = (index - (count - 1) / 2) * (clip.dx < 0 || clip.dy > 0 ? -1 : 1);
  const away = Math.min(GATHER, Math.hypot(clip.x - port.x, clip.y - port.y) / 3);
  const gather: Anchor = { x: port.x + (end === 'source' ? away : -away), y: port.y + side * RIBBON_PITCH, dx: 1, dy: 0 };
  return end === 'source'
    ? [between(port, gather), alongside(between(gather, clip), side * RIBBON_PITCH, side * CLIP_PITCH)]
    : [alongside(between(clip, gather), side * CLIP_PITCH, side * RIBBON_PITCH), between(gather, port)];
}

/**
 * Bends a cable so it keeps its distance from its neighbours through a curve;
 * the same curve merely shifted would close up wherever it runs at an angle.
 * `from` and `to` are how far right of the ribbon's middle it starts and ends.
 */
function alongside([a, c1, c2, b]: Segment, from: number, to: number): Segment {
  const right = (p: Point, q: Point): Point => {
    const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return { x: -(q.y - p.y) / length, y: (q.x - p.x) / length };
  };
  const middle = right(c1, c2);
  // Moves a corner of the curve's outline to where the shifted sides meet.
  const corner = (c: Point, side: Point, distance: number): Point => {
    const facing = Math.max(0.5, 1 + side.x * middle.x + side.y * middle.y);
    return { x: c.x + distance * ((side.x + middle.x) / facing - side.x), y: c.y + distance * ((side.y + middle.y) / facing - side.y) };
  };
  return [a, corner(c1, right(a, c1), from), corner(c2, right(c2, b), to), b];
}
