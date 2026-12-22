/**
 * The Crossover's band: the incoming spectrum, the share of it each output
 * takes, and each output's level. The dotted lines are the splits, where
 * neighbouring bands are equally loud (6 dB down).
 */
import { biquadResponse } from '../audio/dsp/biquad';
import { COLORS, formatDb, setFont } from './signal';
import { drawSpectrum, frequencySteps, frequencyX } from './spectrum';

const FREQS = 160;
const NAMES = ['Low', 'Mid', 'High'];
/** The curves run from 0 dB at TOP down to this at the bottom edge. */
const FLOOR = -48;
const TOP = 36;
const BUTTERWORTH_DB = 20 * Math.log10(Math.SQRT1_2);

export class CrossoverPicture {
  private freqs = frequencySteps(FREQS);
  private curves = NAMES.map(() => new Float32Array(FREQS));
  private bins?: Float32Array<ArrayBuffer>;
  /** The settings the curves were worked out for. */
  private key = '';

  draw(g: CanvasRenderingContext2D, width: number, height: number, analyser: AnalyserNode | null, lowSplit: number, highSplit: number, rms: number[]) {
    if (analyser) drawSpectrum(g, analyser, (this.bins ??= new Float32Array(analyser.frequencyBinCount)), width, height);
    this.work(lowSplit, highSplit, analyser?.context.sampleRate ?? 48000);

    const splits = [lowSplit, highSplit].map((f) => frequencyX(f, width));
    g.strokeStyle = COLORS.dim;
    g.lineWidth = 1;
    g.setLineDash([2, 3]);
    g.beginPath();
    for (const x of splits) {
      g.moveTo(x, 0);
      g.lineTo(x, height);
    }
    g.stroke();
    g.setLineDash([]);

    g.strokeStyle = COLORS.text;
    g.lineWidth = 1.3;
    for (const curve of this.curves) {
      g.beginPath();
      for (let i = 0; i < FREQS; i++) {
        const db = 20 * Math.log10(Math.max(curve[i], 1e-6));
        g.lineTo(frequencyX(this.freqs[i], width), Math.min(height + 2, TOP + (db / FLOOR) * (height - TOP)));
      }
      g.stroke();
    }

    setFont(g, `400 8px 'Roboto Mono', monospace`);
    const edges = [0, splits[0], Math.max(...splits), width];
    NAMES.forEach((name, i) => {
      const [from, to] = [edges[i], edges[i + 1]];
      // Too narrow to label without running into its neighbours.
      if (to - from < 46) return;
      const centred = (text: string, y: number) => g.fillText(text, (from + to) / 2 - g.measureText(text).width / 2, y);
      g.fillStyle = COLORS.dim;
      centred(name, 13);
      g.fillStyle = COLORS.text;
      centred(formatDb(rms[i]), 24);
    });
    g.fillStyle = '#4A535E';
    for (const [f, t] of [[100, '100'], [1000, '1k'], [10000, '10k']] as const) g.fillText(t, frequencyX(f, width) + 2, height - 4);
  }

  private work(lowSplit: number, highSplit: number, sampleRate: number) {
    const key = `${lowSplit} ${highSplit} ${sampleRate}`;
    if (key === this.key) return;
    this.key = key;
    const filter = (mode: string, at: number) => {
      const out = new Float32Array(FREQS);
      biquadResponse(mode, at, BUTTERWORTH_DB, sampleRate, this.freqs, out);
      return out.map((m) => m * m); // each filter is there twice
    };
    const [belowLow, aboveLow] = [filter('lowpass', lowSplit), filter('highpass', lowSplit)];
    const [belowHigh, aboveHigh] = [filter('lowpass', highSplit), filter('highpass', highSplit)];
    this.curves = [belowLow, aboveLow.map((m, i) => m * belowHigh[i]), aboveLow.map((m, i) => m * aboveHigh[i])];
  }
}
