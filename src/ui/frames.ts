/**
 * Everything that animates shares one requestAnimationFrame loop, so the cost
 * of a frame follows what's on screen rather than the size of the patch:
 * drawings belonging to shapes outside the view are skipped entirely.
 */
import { useEffect, useRef } from 'react';

/** What the loop needs to know about the canvas; see watchView. */
interface View {
  /** What the ids of things drawn on it start with; only a macro's canvas has one. */
  prefix: string;
  /** Ids of shapes that are out of view. */
  culled(): ReadonlySet<string>;
  /** How many modules are in view. */
  modules(): number;
  zoom(): number;
  /** Whether the canvas is being panned or zoomed. */
  moving(): boolean;
}

interface Task {
  /** The canvas it's on, and its shape there. */
  prefix: string;
  shapeId: string;
  draw(now: number, settle: boolean): void;
  /** Frames seen so far; starts staggered, so tasks taking turns don't all land on one frame. */
  count: number;
}

/**
 * Modules in view that can be drawn on every frame. With more than this, they
 * take turns (every second frame, every third …): each is small on screen by
 * then, and the canvas itself keeps moving at full speed.
 */
const MODULES_PER_FRAME = 45;
/** Fewer while panning or zooming, when moving the canvas is most of the work and nobody is reading meters. */
const MODULES_PER_MOVING_FRAME = 24;

/** How many frames apart to draw, with this many modules in view. */
export const turnsFor = (modules: number, moving = false) => Math.max(1, Math.ceil(modules / (moving ? MODULES_PER_MOVING_FRAME : MODULES_PER_FRAME)));

/**
 * Text, lights and cable brightness change this many frames apart (~15 times a
 * second): faster can't be read, and each change repaints the page around it.
 */
const SETTLE_FRAMES = 4;

const NOTHING: ReadonlySet<string> = new Set();
/** Canvases are drawn before the page is touched: text in a canvas needs the page's styles settled, and each alternation would settle them again. */
const canvases = new Set<Task>();
const tasks = new Set<Task>();
const nowhere: View = { prefix: '', culled: () => NOTHING, modules: () => 0, zoom: () => 1, moving: () => false };
/** The canvases there are, the one in use last: whatever is under an open macro holds still. */
let views: View[] = [];
let running = 0;
let stagger = 0;

/** Counts frames, so readings can be shared by everything drawn in one. */
export let frameNumber = 0;
/** Canvas pixels per CSS pixel that suit the zoom, before the device's own ratio. */
export let resolution = 1;
/** Resizing a canvas is slow, so it waits until zooming has stopped for this long … */
const ZOOM_REST_MS = 150;
/** … and then happens to this many a frame. */
const RESIZES_PER_FRAME = 4;
let resizes = 0;
let zoom = 0;
let zoomedAt = 0;

/** Whether a canvas may be resized in this frame. */
export function claimResize(): boolean {
  return resizes++ < RESIZES_PER_FRAME;
}

/** Powers of two, so most changes of zoom need no resizing at all. */
export function resolutionFor(zoom: number): number {
  return Math.min(4, Math.max(0.25, 2 ** Math.ceil(Math.log2(zoom) - 0.2)));
}

/** Tells the loop which canvas it's drawing on, until the function returned is called. */
export function watchView(view: View): () => void {
  views.push(view);
  return () => {
    views = views.filter((v) => v !== view);
  };
}

function tick(now: number) {
  running = requestAnimationFrame(tick);
  frameNumber++;
  resizes = 0;
  const view = views.at(-1) ?? nowhere;
  const current = view.zoom();
  if (current !== zoom) {
    zoom = current;
    zoomedAt = now;
  } else if (now - zoomedAt > ZOOM_REST_MS) {
    resolution = resolutionFor(zoom);
  }
  const culled = view.culled();
  const turns = turnsFor(view.modules(), view.moving());
  const settleEvery = turns * Math.max(1, Math.round(SETTLE_FRAMES / turns));
  for (const group of [canvases, tasks]) {
    for (const task of group) {
      if (task.prefix !== view.prefix || culled.has(task.shapeId)) continue;
      const count = task.count++;
      if (count % turns === 0) task.draw(now, count % settleEvery === 0);
    }
  }
}

/**
 * Runs `draw` on every frame (or its turn; see MODULES_PER_FRAME) while
 * mounted, `active`, and its shape is in view.
 * `nodeId` is the shape's id, as the engine knows it.
 * `settle` is true on the frames when text, lights and the like should update.
 * `draw` may change between renders. `canvas` is for drawings that only paint
 * a canvas.
 */
export function useFrame(nodeId: string, draw: (now: number, settle: boolean) => void, { active = true, canvas = false } = {}) {
  const ref = useRef(draw);
  ref.current = draw;
  useEffect(() => {
    if (!active) return;
    const start = nodeId.lastIndexOf('/') + 1;
    const task: Task = { prefix: nodeId.slice(0, start), shapeId: nodeId.slice(start), draw: (now, settle) => ref.current(now, settle), count: stagger++ };
    const group = canvas ? canvases : tasks;
    group.add(task);
    if (!running) running = requestAnimationFrame(tick);
    return () => {
      group.delete(task);
      if (tasks.size || canvases.size) return;
      cancelAnimationFrame(running);
      running = 0;
    };
  }, [nodeId, active, canvas]);
}
