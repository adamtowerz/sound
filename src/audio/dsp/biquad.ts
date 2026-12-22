/**
 * The response of a Web Audio BiquadFilterNode, worked out from its settings
 * (formulas from the Web Audio spec). The node's own getFrequencyResponse only
 * knows the values its parameters are set to, not what cables add to them.
 */
export function biquadResponse(mode: string, cutoff: number, q: number, sampleRate: number, frequencies: Float32Array, magnitude: Float32Array) {
  const w0 = (2 * Math.PI * Math.min(cutoff, sampleRate / 2)) / sampleRate;
  const cos = Math.cos(w0);
  // Low- and highpass take their Q in decibels; the others as a plain ratio.
  const inDb = mode === 'lowpass' || mode === 'highpass';
  const alpha = Math.sin(w0) / (2 * (inDb ? 10 ** (q / 20) : q));
  const [b0, b1, b2] =
    mode === 'lowpass' ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
    : mode === 'highpass' ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
    : mode === 'bandpass' ? [alpha, 0, -alpha]
    : [1, -2 * cos, 1]; // notch
  const [a0, a1, a2] = [1 + alpha, -2 * cos, 1 - alpha];
  for (let i = 0; i < frequencies.length; i++) {
    const w = (2 * Math.PI * frequencies[i]) / sampleRate;
    const [c1, s1, c2, s2] = [Math.cos(w), Math.sin(w), Math.cos(2 * w), Math.sin(2 * w)];
    const top = Math.hypot(b0 + b1 * c1 + b2 * c2, b1 * s1 + b2 * s2);
    const bottom = Math.hypot(a0 + a1 * c1 + a2 * c2, a1 * s1 + a2 * s2);
    magnitude[i] = top / bottom;
  }
}
