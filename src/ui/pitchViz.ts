/**
 * The lower part of the Oscillator's band: its pitch over the last second and a
 * half, the same stretch as the Envelope's, on a scale of octaves. One line per
 * voice. Where the pitch moves too fast to follow, as when one oscillator
 * modulates another, the shaded part is the range it covers.
 */
import { calm, PITCH_STEPS_PER_SECOND, type Range } from '../audio/dsp/pitch';
import type { PitchReading } from '../audio/types';
import { COLORS, setFont } from './signal';

const STEPS = 1.5 * PITCH_STEPS_PER_SECOND;
const RANGE = 'rgba(167,176,186,0.28)';
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** C0, the bottom of the scale: below here is a rumble, and FM can push a pitch through zero. */
const C0 = 440 * 2 ** (-57 / 12);
const MAX_OCTAVE = 11;

/** Octaves above C0, so whole numbers are Cs. */
const octaveOf = (hz: number) => Math.min(MAX_OCTAVE, Math.max(0, Math.log2(Math.max(hz, 1) / C0)));

function noteName(hz: number): string {
  const n = Math.round(octaveOf(hz) * 12);
  return `${NOTES[n % 12]}${Math.floor(n / 12)}`;
}

/** The octaves to show for pitches from `min` to `max` Hz: whole ones, and at least two so a semitone doesn't look like a leap. */
export function octaveRange(min: number, max: number): [number, number] {
  let low = Math.floor(octaveOf(min));
  let high = Math.max(low + 1, Math.ceil(octaveOf(max)));
  if (high - low < 2) {
    // Grow towards whichever side is closer to the edge.
    if (octaveOf(min) - low < high - octaveOf(max) && low > 0) low--;
    else high++;
  }
  return [low, high];
}

export class PitchTrace {
  /** Each step's voices, oldest first. */
  private history: Range[][] = [];
  /** The audio time it's been followed up to. */
  since = 0;

  clear() {
    this.history = [];
    this.since = 0;
  }

  add({ steps, until }: PitchReading) {
    this.since = until;
    this.history.push(...steps);
    if (this.history.length > STEPS) this.history.splice(0, this.history.length - STEPS);
  }

  /** `idle`: the frequency to centre on while there's nothing to show. */
  draw(g: CanvasRenderingContext2D, top: number, width: number, height: number, idle: number) {
    const { history } = this;
    let [min, max] = [Infinity, -Infinity];
    for (const step of history) {
      for (const v of step) {
        min = Math.min(min, v.min);
        max = Math.max(max, v.max);
      }
    }
    const [low, high] = max > 0 ? octaveRange(min, max) : octaveRange(idle, idle);
    const pad = 6;
    const y = (hz: number) => top + pad + ((high - octaveOf(hz)) / (high - low)) * (height - pad * 2);
    const x = (i: number) => ((STEPS - history.length + i) / (STEPS - 1)) * width;

    g.fillStyle = COLORS.line;
    g.fillRect(0, top, width, 1);
    setFont(g, `400 8px 'Roboto Mono', monospace`);
    // A line per octave, named where there's room.
    const every = Math.ceil((high - low) / 4);
    for (let octave = low; octave <= high; octave++) {
      const at = Math.round(y(C0 * 2 ** octave));
      g.fillStyle = COLORS.meterOff;
      g.fillRect(0, at, width, 1);
      if ((octave - low) % every) continue;
      g.fillStyle = COLORS.dim;
      g.fillText(`C${octave}`, 4, octave === high ? at + 8 : at - 2);
    }

    const voices = Math.max(0, ...history.map((step) => step.length));
    const lines = Array.from({ length: voices }, (_, v) => calm(history.map((step) => step[v])));
    for (const line of lines) {
      // A voice comes and goes with the chord, so its line may be in pieces.
      for (let i = 0; i < line.length; i++) {
        if (!line[i]) continue;
        const from = i;
        while (i < line.length && line[i]) i++;
        g.beginPath();
        for (let k = from; k < i; k++) g.lineTo(x(k), y(line[k]!.max) - 0.5);
        for (let k = i - 1; k >= from; k--) g.lineTo(x(k), y(line[k]!.min) + 0.5);
        g.closePath();
        g.fillStyle = RANGE;
        g.fill();
        g.beginPath();
        for (let k = from; k < i; k++) g.lineTo(x(k), y(line[k]!.mean));
        g.strokeStyle = COLORS.text;
        g.lineWidth = 1.2;
        g.stroke();
      }
    }

    const now = lines.flatMap((line) => line.at(-1) ?? []);
    if (!now.length) return;
    for (const v of now) {
      g.fillStyle = COLORS.bright;
      g.beginPath();
      g.arc(width - 3, y(v.mean), 2, 0, Math.PI * 2);
      g.fill();
    }
    // One name: chords' would run into each other, and each has its own line anyway.
    if (now.length > 1) return;
    const name = noteName(now[0].mean);
    const at = y(now[0].mean);
    g.fillStyle = COLORS.bright;
    g.fillText(name, width - 8 - g.measureText(name).width, at < top + 20 ? at + 11 : at - 5);
  }
}
