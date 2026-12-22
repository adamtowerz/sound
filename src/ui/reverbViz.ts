/**
 * The Reverb's band: how one click fades away, level (0 to −60 dB) against
 * time. The solid line is the lows, whose slope is the decay knob; the dashed
 * line is the highs, pulled in by damping. The bar at the left is the click
 * itself (the dry signal).
 */
import { decayAt, type ReverbParams } from '../audio/dsp/reverb';
import { COLORS, setFont } from './signal';

const FLOOR_DB = -60;
const LOW_HZ = 100;
const HIGH_HZ = 5000;
/** Widths of time the band can show, so the slope visibly changes with decay. */
const SPANS = [0.5, 1, 2, 5, 10, 20, 60];

const seconds = (s: number) => `${s < 10 ? s.toFixed(1) : Math.round(s)} s`;

export function drawReverb(g: CanvasRenderingContext2D, width: number, height: number, p: ReverbParams) {
  const lows = decayAt(LOW_HZ, p);
  const highs = decayAt(HIGH_HZ, p);
  const span = SPANS.find((s) => s >= lows) ?? SPANS[SPANS.length - 1];
  const left = 10;
  const top = 34;
  const base = height - 16;
  const toX = (t: number) => left + (t / span) * (width - left - 8);
  const toY = (db: number) => top + (Math.max(FLOOR_DB, Math.min(0, db)) / FLOOR_DB) * (base - top);
  const db = (gain: number) => 20 * Math.log10(Math.max(gain, 1e-6));

  // Time grid.
  setFont(g, `400 8px 'Roboto Mono', monospace`);
  g.strokeStyle = COLORS.meterOff;
  g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const x = Math.round(toX((span * i) / 4)) + 0.5;
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x, base);
    g.stroke();
  }
  g.fillStyle = COLORS.dim;
  g.fillText('0', left, height - 5);
  g.textAlign = 'right';
  g.fillText(`${span} s`, width - 8, height - 5);
  g.textAlign = 'left';

  const wet = db(p.mix);
  const tail = (decay: number) => {
    // Straight in dB, from the wet level down to the floor.
    const end = Math.min(span, (decay * (wet - FLOOR_DB)) / -FLOOR_DB);
    g.beginPath();
    g.moveTo(toX(0), toY(wet));
    g.lineTo(toX(Math.max(0, end)), toY(wet + (FLOOR_DB * end) / decay));
    return Math.max(0, end);
  };
  const end = tail(lows);
  g.lineTo(toX(end), base);
  g.lineTo(toX(0), base);
  g.closePath();
  g.fillStyle = 'rgba(167,176,186,0.12)';
  g.fill();
  tail(lows);
  g.strokeStyle = COLORS.text;
  g.lineWidth = 1.4;
  g.stroke();
  tail(highs);
  g.setLineDash([3, 3]);
  g.stroke();
  g.setLineDash([]);

  const dry = toY(db(1 - p.mix));
  g.fillStyle = COLORS.bright;
  g.fillRect(toX(0) - 1, dry, 2, base - dry);

  // Key, with the numbers.
  const key = (y: number, name: string, value: number, dash: number[]) => {
    g.strokeStyle = COLORS.text;
    g.setLineDash(dash);
    g.beginPath();
    g.moveTo(8, y - 3);
    g.lineTo(22, y - 3);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = COLORS.text;
    g.fillText(`${name} ${seconds(value)}`, 27, y);
  };
  key(13, 'Lows', lows, []);
  key(25, 'Highs', highs, [3, 3]);
}
