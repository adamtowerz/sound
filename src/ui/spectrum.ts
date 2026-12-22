/** Frequency drawings: 20 Hz to 20 kHz across a band, evenly by octave. */

const LOW = 20;
const RANGE = 1000;
const COLUMNS = 72;

export const frequencyX = (f: number, width: number) => (Math.log(f / LOW) / Math.log(RANGE)) * width;

/** `count` frequencies evenly spaced across the picture. */
export const frequencySteps = (count: number) => Float32Array.from({ length: count }, (_, i) => LOW * RANGE ** (i / (count - 1)));

/** What a signal is made of right now, as bars. `bins` is scratch space, one per analyser bin. */
export function drawSpectrum(g: CanvasRenderingContext2D, analyser: AnalyserNode, bins: Float32Array<ArrayBuffer>, width: number, height: number) {
  analyser.getFloatFrequencyData(bins);
  const nyquist = analyser.context.sampleRate / 2;
  g.fillStyle = '#323943';
  for (let c = 0; c < COLUMNS; c++) {
    const f0 = LOW * RANGE ** (c / COLUMNS);
    const f1 = LOW * RANGE ** ((c + 1) / COLUMNS);
    let peak = -Infinity;
    for (let b = Math.floor((f0 / nyquist) * bins.length); b <= Math.min(bins.length - 1, Math.floor((f1 / nyquist) * bins.length)); b++) peak = Math.max(peak, bins[b]);
    const h = Math.max(0, Math.min(1, (peak + 100) / 80)) * height;
    const x = frequencyX(f0, width);
    g.fillRect(x, height - h, Math.max(1, frequencyX(f1, width) - x - 1), h);
  }
}
