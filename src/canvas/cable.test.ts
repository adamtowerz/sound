import { describe, expect, it } from 'vitest';
import { cablePath, cableSegments, CLIP_PITCH, clipFlow, nearestOn, pointOn, ribbonSegments, slotAnchor, slotOrder, type Anchor, type ClipAxis, type Member, type Point } from './cable';

const port = (x: number, y: number): Anchor => ({ x, y, dx: 1, dy: 0 });

/** The full path of every member through one clip. */
function routes(members: Member[], clip: Point, axis: ClipAxis) {
  const order = slotOrder(members, clip, axis);
  const passes = members.map((m) => ({ previous: m.source, next: m.destination }));
  const flow = clipFlow(passes, axis);
  return members.map((m, i) => cableSegments([port(m.source.x, m.source.y), slotAnchor(clip, axis, order.indexOf(m.id), order.length, passes[i], flow), port(m.destination.x, m.destination.y)]));
}

/** How often two cables cross after leaving the clip. */
function crossings(a: ReturnType<typeof cableSegments>, b: ReturnType<typeof cableSegments>) {
  const line = (s: ReturnType<typeof cableSegments>) => Array.from({ length: 80 }, (_, i) => pointOn(s[1], i / 79));
  const [p, q] = [line(a), line(b)];
  const side = (u: Point, v: Point, w: Point) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
  let n = 0;
  for (let i = 1; i < p.length; i++)
    for (let j = 1; j < q.length; j++)
      if (side(p[i - 1], p[i], q[j - 1]) * side(p[i - 1], p[i], q[j]) < 0 && side(q[j - 1], q[j], p[i - 1]) * side(q[j - 1], q[j], p[i]) < 0) n++;
  return n;
}

describe('cable paths', () => {
  it('are one continuous line without kinks', () => {
    const anchors = [port(0, 0), { x: 200, y: 80, dx: 0, dy: 1 }, { x: 400, y: 200, dx: 1, dy: 0 }, port(600, 0)];
    const segments = cableSegments(anchors);
    expect(segments).toHaveLength(3);
    for (let i = 1; i < segments.length; i++) {
      const [before, after] = [segments[i - 1], segments[i]];
      expect(after[0]).toEqual(before[3]);
      const arriving = { x: before[3].x - before[2].x, y: before[3].y - before[2].y };
      const leaving = { x: after[1].x - after[0].x, y: after[1].y - after[0].y };
      expect(arriving.x * leaving.y - arriving.y * leaving.x).toBeCloseTo(0);
      expect(arriving.x * leaving.x + arriving.y * leaving.y).toBeGreaterThan(0);
    }
    expect(cablePath(segments).match(/C/g)).toHaveLength(3);
  });

  it('report the nearest segment, so a new clip lands in the right place along the route', () => {
    const segments = cableSegments([port(0, 0), port(200, 0), port(400, 0)]);
    expect(nearestOn(segments, { x: 90, y: 10 }).segment).toBe(0);
    expect(nearestOn(segments, { x: 310, y: 10 }).segment).toBe(1);
    expect(nearestOn(segments, { x: 310, y: 10 }).distance).toBeLessThan(15);
  });
});

describe('clip slots', () => {
  it('hold cables at a fixed pitch around the centre', () => {
    const ys = [0, 1, 2].map((i) => slotAnchor({ x: 0, y: 100 }, 'horizontal', i, 3, { previous: { x: -9, y: 0 }, next: { x: 9, y: 0 } }, 1).y);
    expect(ys).toEqual([100 - CLIP_PITCH, 100, 100 + CLIP_PITCH]);
  });

  it('send every cable the way the bundle goes, except one running back', () => {
    const up = { previous: { x: -300, y: 200 }, next: { x: 300, y: -200 } };
    const slightlyDown = { previous: { x: -300, y: -10 }, next: { x: 300, y: 10 } };
    const back = { previous: { x: 0, y: -200 }, next: { x: 50, y: 200 } };
    const flow = clipFlow([up, up, slightlyDown], 'vertical');
    expect([up, slightlyDown, back].map((pass) => slotAnchor({ x: 0, y: 0 }, 'vertical', 0, 1, pass, flow).dy)).toEqual([-1, -1, 1]);
  });

  it('shape a leg the same drawn alone as in the whole cable', () => {
    const [from, to] = [port(-300, 20), port(80, -300)];
    const held = slotAnchor({ x: 0, y: 0 }, 'vertical', 0, 1, { previous: from, next: to }, -1);
    expect([...cableSegments([from, held]), ...cableSegments([held, to])]).toEqual(cableSegments([from, held, to]));
  });

  // However a cable approaches, it has to run along the clip, not across it.
  it.each(['horizontal', 'vertical'] as const)('line cables up before they reach a %s clip', (axis) => {
    for (let a = 0; a < 360; a += 15) {
      for (let b = 0; b < 360; b += 15) {
        const at = (deg: number): Point => ({ x: 300 * Math.cos((deg * Math.PI) / 180), y: 300 * Math.sin((deg * Math.PI) / 180) });
        const pass = { previous: at(a), next: at(b) };
        const [enter, leave] = cableSegments([port(pass.previous.x, pass.previous.y), slotAnchor({ x: 0, y: 0 }, axis, 0, 1, pass, clipFlow([pass], axis)), port(pass.next.x, pass.next.y)]);
        for (const spots of [Array.from({ length: 400 }, (_, i) => pointOn(enter, 1 - i / 400)), Array.from({ length: 400 }, (_, i) => pointOn(leave, i / 400))]) {
          const p = spots.find((q) => Math.hypot(q.x, q.y) >= 12)!;
          const off = axis === 'horizontal' ? Math.atan2(Math.abs(p.y), Math.abs(p.x)) : Math.atan2(Math.abs(p.x), Math.abs(p.y));
          expect((off * 180) / Math.PI).toBeLessThan(20);
        }
      }
    }
  });

  // Every way a bundle can leave a clip: down or up, to the right or left.
  it.each([
    ['horizontal, right', 'horizontal', { x: 0, y: 0 }, { x: 600, y: 0 }],
    ['down and right', 'vertical', { x: 0, y: -400 }, { x: 600, y: 300 }],
    ['up and right', 'vertical', { x: 0, y: 700 }, { x: 600, y: -300 }],
  ] as const)('sort cables so they never cross on the way out: %s', (_, axis, from, to) => {
    const members: Member[] = [2, 0, 3, 1].map((n) => ({ id: `w${n}`, source: { x: from.x, y: from.y + ((n * 7) % 4) * 50 }, destination: { x: to.x, y: to.y + n * 54 } }));
    const paths = routes(members, { x: 300, y: 80 }, axis);
    for (let i = 0; i < paths.length; i++) for (let j = 0; j < i; j++) expect(crossings(paths[i], paths[j])).toBe(0);
  });

  it('are stable when two cables share a destination', () => {
    const m = (id: string, y: number): Member => ({ id, source: { x: 0, y }, destination: { x: 100, y: 0 } });
    expect(slotOrder([m('b', 50), m('a', 10)], { x: 50, y: 0 }, 'horizontal')).toEqual(['a', 'b']);
    expect(slotOrder([m('a', 10), m('b', 50)], { x: 50, y: 0 }, 'horizontal')).toEqual(['a', 'b']);
  });
});

describe('ribbons', () => {
  const clip = (axis: ClipAxis, sign: number, i: number): Anchor => {
    const at = (i - 1.5) * CLIP_PITCH;
    return axis === 'horizontal' ? { x: 0, y: at, dx: sign, dy: 0, held: true } : { x: at, y: 0, dx: 0, dy: sign, held: true };
  };
  const spots = (s: ReturnType<typeof cableSegments>[number]) => Array.from({ length: 41 }, (_, i) => pointOn(s, i / 40));

  // A cable is 2.2 wide, so any closer than that and they'd merge.
  it.each([
    ['level', 'horizontal', 1, port(300, 10)],
    ['steep', 'horizontal', 1, port(200, -300)],
    ['doubling back', 'horizontal', -1, port(-200, 300)],
    ['down out of a turned clip', 'vertical', 1, port(300, 300)],
    ['up out of a turned clip', 'vertical', -1, port(300, -300)],
  ] as const)('stay side by side until just before the port: %s', (_, axis, sign, to) => {
    const runs = [0, 1, 2, 3].map((i) => ribbonSegments(to, 'destination', clip(axis, sign, i), i, 4));
    for (const run of runs) expect(run[1][3]).toMatchObject({ x: to.x, y: to.y });
    for (let i = 1; i < 4; i++) {
      const [a, b] = [spots(runs[i - 1][0]), spots(runs[i][0])];
      expect(Math.min(...a.flatMap((p) => b.map((q) => Math.hypot(p.x - q.x, p.y - q.y))))).toBeGreaterThan(2.4);
    }
  });

  it('do the same leaving a port they share', () => {
    const runs = [0, 1].map((i) => ribbonSegments(port(-300, 0), 'source', clip('horizontal', 1, i + 1), i, 2));
    for (const run of runs) expect(run[0][0]).toMatchObject({ x: -300, y: 0 });
    expect(runs[1][0][3].y - runs[0][0][3].y).toBeCloseTo(3.4);
  });
});
