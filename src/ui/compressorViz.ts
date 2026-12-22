/**
 * The Compressor's band, two pictures on the same dB scale:
 *
 * - Top: the last few seconds of level. The solid body is what comes out, the
 *   highlighted part above it is what's being turned down, so the top edge of
 *   the two together is what went in. (Turning up, it's the other way round:
 *   the highlighted part is what's been added.) The dashed line is the threshold.
 * - Bottom: the curve, input level across and output level up. The diagonal
 *   is "no change"; the drop from it to the dot is the reduction right now.
 *   The same thing is written out beside it.
 */
import { liftedLevel, outputLevel } from '../audio/dsp/compressor';
import { COLORS, setFont } from './signal';

const FLOOR = -60;
const FRAMES = 300;

/** Levels in dB, as reported by the audio thread. */
export interface CompressorLevels {
  input: number;
  output: number;
  /** What the detector hears: the input, or the sidechain when patched. */
  level: number;
  reduction: number;
  threshold: number;
  ratio: number;
  sidechained: boolean;
  /** Turning quiet signals up rather than loud ones down. */
  upward?: boolean;
}

export type CompressorHistory = CompressorLevels[];

const font = `400 8px 'Roboto Mono', monospace`;
const BODY = 'rgba(167,176,186,0.22)';
const REMOVED = 'rgba(230,234,238,0.6)';
const dbText = (db: number) => `${db.toFixed(1).replace('-', '−')} dB`;

export function drawCompressor(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  now: CompressorLevels,
  history: CompressorHistory,
  /** How many points of history to add; 0 while audio is off. */
  points: number,
) {
  remember(history, now, points);
  setFont(g, font);
  const split = Math.round(height * 0.56);
  drawLevels(g, width, split, now, history, { max: 0, min: FLOOR, line: 'Threshold' });
  g.fillStyle = COLORS.line;
  g.fillRect(0, split, width, 1);
  drawCurve(g, split + 1, width, height - split - 1, now);
}

/** The Limiter's band: the same picture of level over time, against its ceiling, with room above 0 dB for what it's catching. */
export function drawLimiter(g: CanvasRenderingContext2D, width: number, height: number, now: CompressorLevels, history: CompressorHistory, points: number) {
  remember(history, now, points);
  setFont(g, font);
  drawLevels(g, width, height, now, history, { max: 12, min: -36, line: 'Ceiling' });
}

function remember(history: CompressorHistory, now: CompressorLevels, points: number) {
  for (let i = 0; i < points; i++) history.push(now);
  if (history.length > FRAMES) history.splice(0, history.length - FRAMES);
}

function drawLevels(g: CanvasRenderingContext2D, width: number, height: number, now: CompressorLevels, history: CompressorHistory, scale: { max: number; min: number; line: string }) {
  const top = 20;
  const y = (db: number) => top + Math.min(1, Math.max(0, (db - scale.max) / (scale.min - scale.max))) * (height - top);
  const x = (i: number) => ((FRAMES - history.length + i) / (FRAMES - 1)) * width;
  const edge = (key: 'input' | 'output' | 'level') => history.forEach((h, i) => (i ? g.lineTo(x(i), y(h[key])) : g.moveTo(x(i), y(h[key]))));

  if (history.length > 1) {
    // What comes out, or as much of it as came in.
    g.beginPath();
    if (now.upward) history.forEach((h, i) => g.lineTo(x(i), y(Math.min(h.input, h.output))));
    else edge('output');
    g.lineTo(width, height);
    g.lineTo(x(0), height);
    g.closePath();
    g.fillStyle = BODY;
    g.fill();
    // What's changed: between the output and the input.
    g.beginPath();
    edge(now.upward ? 'output' : 'input');
    for (let i = history.length - 1; i >= 0; i--) g.lineTo(x(i), y(Math.min(history[i].input, history[i].output)));
    g.closePath();
    g.fillStyle = REMOVED;
    g.fill();
    // With a sidechain, the threshold applies to that signal, so show it.
    if (now.sidechained) {
      g.beginPath();
      edge('level');
      // A dark casing, like the cables', keeps it readable over the light area.
      g.strokeStyle = COLORS.band;
      g.lineWidth = 3.5;
      g.stroke();
      g.strokeStyle = COLORS.bright;
      g.lineWidth = 1.2;
      g.stroke();
    }
  }

  const ty = Math.round(y(now.threshold)) + 0.5;
  g.strokeStyle = COLORS.bright;
  g.lineWidth = 1;
  g.setLineDash([3, 3]);
  g.beginPath();
  g.moveTo(0, ty);
  g.lineTo(width, ty);
  g.stroke();
  g.setLineDash([]);
  label(g, scale.line, 4, ty > top + 12 ? ty - 4 : ty + 10);

  // Key
  let kx = 6;
  const key = (text: string, fill: string, line = false) => {
    g.fillStyle = fill;
    if (line) g.fillRect(kx, 9, 7, 1);
    else g.fillRect(kx, 6, 7, 7);
    g.fillStyle = COLORS.text;
    g.fillText(text, kx + 10, 12.5);
    kx += 20 + g.measureText(text).width;
  };
  key(now.upward ? 'In' : 'Out', BODY);
  key(now.upward ? 'Turned up' : 'Turned down', REMOVED);
  if (now.sidechained) key('Side', COLORS.bright, true);
}

function drawCurve(g: CanvasRenderingContext2D, top: number, width: number, height: number, now: CompressorLevels) {
  const { threshold, ratio, level, reduction } = now;
  const size = Math.min(height - 24, width * 0.55);
  const x0 = 16;
  const y0 = top + 8;
  const x = (db: number) => x0 + (1 - db / FLOOR) * size;
  const y = (db: number) => y0 + (db / FLOOR) * size;

  g.strokeStyle = COLORS.line;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x0 + 0.5, y0);
  g.lineTo(x0 + 0.5, y0 + size + 0.5);
  g.lineTo(x0 + size, y0 + size + 0.5);
  g.moveTo(x(FLOOR), y(FLOOR));
  g.lineTo(x(0), y(0));
  g.stroke();
  g.fillStyle = COLORS.dim;
  g.fillText('In', x0 + size - 10, y0 + size + 10);
  g.save();
  g.translate(x0 - 5, y0 + 16);
  g.rotate(-Math.PI / 2);
  g.fillText('Out', 0, 0);
  g.restore();

  g.strokeStyle = COLORS.dim;
  g.setLineDash([3, 3]);
  g.beginPath();
  g.moveTo(Math.round(x(threshold)) + 0.5, y0);
  g.lineTo(Math.round(x(threshold)) + 0.5, y0 + size);
  g.stroke();
  g.setLineDash([]);

  g.strokeStyle = COLORS.text;
  g.lineWidth = 1.5;
  g.beginPath();
  for (let db = FLOOR; db <= 0; db += 0.5) g.lineTo(x(db), y((now.upward ? liftedLevel : outputLevel)(db, threshold, ratio)));
  g.stroke();

  if (level > FLOOR) {
    const at = Math.min(0, level);
    const out = Math.max(FLOOR, at - reduction);
    g.strokeStyle = REMOVED;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x(at), y(at));
    g.lineTo(x(at), y(out));
    g.stroke();
    g.fillStyle = COLORS.bright;
    g.beginPath();
    g.arc(x(at), y(out), 3, 0, Math.PI * 2);
    g.fill();
  }

  // The same settings in words.
  const tx = x0 + size + 10;
  const lines: [string, string][] = [
    [`${now.sidechained ? 'Side ' : ''}${now.upward ? 'below' : 'above'}`.replace(/^./, (c) => c.toUpperCase()), COLORS.dim],
    [dbText(threshold), COLORS.text],
    [`${ratio.toFixed(1)} dB in`, COLORS.dim],
    ['→ 1 dB out', COLORS.dim],
    [now.upward ? 'Turned up' : 'Turned down', COLORS.dim],
    [dbText(Math.max(0, now.upward ? -reduction : reduction)), COLORS.bright],
  ];
  lines.forEach(([text, colour], i) => {
    g.fillStyle = colour;
    g.fillText(text, tx, y0 + 7 + i * 11 + Math.floor(i / 2) * 7);
  });
}

/** Text on a small backing, so it reads over the levels. */
function label(g: CanvasRenderingContext2D, text: string, x: number, y: number) {
  g.fillStyle = 'rgba(24,28,33,0.85)';
  g.fillRect(x - 2, y - 8, g.measureText(text).width + 4, 10);
  g.fillStyle = COLORS.bright;
  g.fillText(text, x, y);
}
