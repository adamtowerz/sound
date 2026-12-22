/**
 * A macro's band: what's inside it, small, and running. Each part is a box
 * where it sits on the macro's own canvas, filled to its level (−60 to 0 dB).
 * On compressors and limiters the bright part is what they're taking off, or
 * adding, as on their own bands. Cables light up with what they carry.
 */
import { engine } from '../audio/engine';
import { insideId } from '../audio/compile';
import type { Miniature } from '../canvas/macros';
import { activityColor, COLORS, latest, levels, meterUnit, setFont } from './signal';

const FILL = 'rgba(167,176,186,0.3)';
const CHANGE = 'rgba(230,234,238,0.7)';
/** Parts whose activity is a yes or no. */
const PLAYERS = new Set(['sequencer', 'arranger', 'clock', 'rate']);

export function drawMiniature(g: CanvasRenderingContext2D, width: number, height: number, picture: Miniature, macro: string) {
  g.fillStyle = COLORS.bg;
  g.fillRect(0, 0, width, height);

  g.lineWidth = 1;
  for (const c of picture.cables) {
    const id = insideId(macro, c.source);
    const analyser = c.gate ? null : engine.getAnalyser(id, c.port);
    const level = c.gate ? (engine.isGateOpen(insideId(macro, c.target), c.targetPort) ? 1 : 0) : analyser ? Math.max(meterUnit(levels(analyser).rms), 0) : 0;
    g.strokeStyle = activityColor(COLORS.line, COLORS.cableHot, 0.2 + level * 0.8);
    if (c.gate) g.setLineDash([3, 2]);
    const reach = Math.max(6, Math.abs(c.to.x - c.from.x) / 2);
    g.beginPath();
    g.moveTo(c.from.x, c.from.y);
    g.bezierCurveTo(c.from.x + reach, c.from.y, c.to.x - reach, c.to.y, c.to.x, c.to.y);
    g.stroke();
    if (c.gate) g.setLineDash([]);
  }

  setFont(g, `600 7px 'Barlow Condensed', sans-serif`);
  for (const b of picture.boxes) {
    const id = insideId(macro, b.id);
    g.fillStyle = b.disabled ? COLORS.disabled : COLORS.face;
    g.fillRect(b.x, b.y, b.width, b.height);

    const status = engine.getStatus(id);
    const analyser = engine.getAnalyser(id);
    // An envelope or LFO is its value; a sound is its level.
    const slow = b.type === 'envelope' || b.type === 'lfo';
    const level = b.disabled ? 0 : PLAYERS.has(b.type) ? (status?.playing ? 1 : 0) : !analyser ? 0 : slow ? Math.min(1, Math.abs(latest(analyser))) : meterUnit(levels(analyser).rms);
    const inside = b.height - 2;
    const top = (unit: number) => b.y + 1 + (1 - unit) * inside;
    g.fillStyle = FILL;
    g.fillRect(b.x + 1, top(level), b.width - 2, level * inside);
    // Turned down: what's missing above the level. Turned up: the part of the level that was added.
    const change = level > 0 ? (status?.values?.reduction ?? 0) / 60 : 0;
    if (Math.abs(change) > 0.005) {
      const from = Math.min(1, Math.max(level, level + change));
      const to = Math.max(0, Math.min(level, level + change));
      g.fillStyle = CHANGE;
      g.fillRect(b.x + 1, top(from), b.width - 2, (from - to) * inside);
    }

    g.strokeStyle = COLORS.dim;
    g.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.round(b.width) - 1, Math.round(b.height) - 1);
    if (b.width > 26 && b.height > 11) {
      const fits = (text: string) => g.measureText(text).width <= b.width - 5;
      const label = [b.label, b.label.split(' ')[0]].find(fits);
      g.fillStyle = b.disabled ? COLORS.disabledText : COLORS.bright;
      if (label) g.fillText(label, b.x + 3, b.y + 8);
    }
  }

  if (!picture.boxes.length) {
    g.fillStyle = COLORS.dim;
    setFont(g, `600 11px 'Barlow Condensed', sans-serif`);
    g.textAlign = 'center';
    g.fillText('Empty: click to open', width / 2, height / 2 + 4);
    g.textAlign = 'left';
  }
}
