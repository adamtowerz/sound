import { describe, expect, it } from 'vitest';
import { LimiterCore, type LimiterParams } from './dsp/limiter';

const SR = 48000;
const params = (o: Partial<LimiterParams> = {}): LimiterParams => ({ ceiling: -6, release: 0.05, lookahead: 0.005, ...o });
const limit = 10 ** (-6 / 20);

/** Runs a signal through in blocks of 128, like the audio thread does. */
function run(inputs: Float32Array[], p: (block: number) => LimiterParams, core = new LimiterCore(SR)) {
  const outputs = inputs.map((c) => new Float32Array(c.length));
  for (let i = 0; i < inputs[0].length; i += 128) {
    const slice = (c: Float32Array) => c.subarray(i, i + 128);
    core.process(inputs.map(slice), outputs.map(slice), p(i / 128));
  }
  return outputs;
}
const make = (n: number, f: (i: number) => number) => Float32Array.from({ length: n }, (_, i) => f(i));
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
/** Repeatable noise. */
const noise = (n: number, gain: number) => {
  let seed = 1;
  return make(n, () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1) * gain);
};

describe('limiter', () => {
  it.each([0, 0.0005, 0.005, 0.02])('lets nothing past the ceiling, with %f s of look-ahead', (lookahead) => {
    const bursts = noise(SR, 4).map((v, i) => (i % 9000 < 700 ? v : v * 0.02));
    expect(peak(run([bursts], () => params({ lookahead }))[0])).toBeLessThanOrEqual(limit + 1e-6);
  });

  it('holds the ceiling while its settings move', () => {
    const [out] = run([noise(SR, 4)], (b) => params({ lookahead: ((b * 7) % 20) / 1000 }));
    expect(peak(out)).toBeLessThanOrEqual(limit + 1e-6);
  });

  it('leaves anything under the ceiling alone, just later', () => {
    const quiet = noise(SR / 2, 0.4);
    const [out] = run([quiet], () => params());
    const late = Math.round(0.005 * SR);
    for (let i = late; i < out.length; i += 97) expect(out[i]).toBeCloseTo(quiet[i - late], 5);
  });

  it('eases down before a peak instead of flattening it', () => {
    const sine = make(SR, (i) => 2 * Math.sin((2 * Math.PI * 1000 * i) / SR));
    const [out] = run([sine], () => params());
    // Once settled it's still a sine: turned down, not clipped.
    const late = Math.round(0.005 * SR);
    for (let i = SR / 2; i < SR; i += 101) expect(out[i]).toBeCloseTo((sine[i - late] / 2) * limit, 2);
  });

  it('comes back up over the release', () => {
    const core = new LimiterCore(SR);
    run([make(4800, () => 2)], () => params(), core);
    const loud = core.reduction;
    run([new Float32Array(Math.round(0.3 * SR))], () => params(), core);
    expect(loud).toBeCloseTo(12, 0);
    expect(core.reduction).toBeLessThan(0.1);
  });

  it('turns both sides down together', () => {
    const [left, right] = run([make(9600, () => 2), make(9600, () => 0.2)], () => params());
    expect(right[9599] / left[9599]).toBeCloseTo(0.1, 3);
  });
});
