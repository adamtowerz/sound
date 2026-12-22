import { describe, expect, it } from 'vitest';
import { CompressorCore, KNEE_DB, liftedLevel, MAX_LIFT, outputLevel, toDb } from './dsp/compressor';
import { getModule } from './modules';
import { buildRows } from '../canvas/layout';

const SR = 48000;
const params = (o: Partial<{ threshold: number; ratio: number; attack: number; release: number }> = {}) => {
  const p = { threshold: -20, ratio: 4, attack: 0.005, release: 0.1, ...o };
  return () => p;
};
/** A steady tone's samples at `db` dBFS (constant level, so peak detection sees it every sample). */
const dc = (db: number, n: number) => new Float32Array(n).fill(10 ** (db / 20));

describe('compressor curve', () => {
  it('passes quiet signals untouched and divides what is over the threshold by the ratio', () => {
    expect(outputLevel(-40, -20, 4)).toBe(-40);
    expect(outputLevel(0, -20, 4)).toBeCloseTo(-15);
    expect(outputLevel(-8, -20, 2)).toBeCloseTo(-14);
  });

  it('bends smoothly through the knee', () => {
    const below = outputLevel(-20 - KNEE_DB / 2, -20, 4);
    const above = outputLevel(-20 + KNEE_DB / 2, -20, 4);
    expect(below).toBeCloseTo(-20 - KNEE_DB / 2);
    expect(above).toBeCloseTo(-20 + KNEE_DB / 2 / 4);
    expect(outputLevel(-20, -20, 4)).toBeLessThan(-20);
  });
});

describe('compressor', () => {
  it('settles at the curve: 12 dB over at 4:1 is turned down 9 dB', () => {
    const c = new CompressorCore(SR);
    const out = new Float32Array(SR);
    c.process([dc(-8, SR)], [out], params());
    expect(c.reduction).toBeCloseTo(9, 1);
    expect(toDb(out[SR - 1])).toBeCloseTo(-17, 1);
  });

  it('takes about the attack time to clamp down, and the release time to let go', () => {
    const c = new CompressorCore(SR);
    const attack = 0.01;
    const n = Math.round(attack * SR);
    c.process([dc(-8, n)], [new Float32Array(n)], params({ attack }));
    expect(c.reduction / 9).toBeCloseTo(1 - Math.exp(-1), 1);
    c.process([dc(-8, SR)], [new Float32Array(SR)], params({ attack }));
    const release = 0.1;
    const m = Math.round(release * SR);
    c.process([dc(-60, m)], [new Float32Array(m)], params({ release }));
    expect(c.reduction / 9).toBeCloseTo(Math.exp(-1), 1);
  });

  it('listens to the sidechain when given one, and reports how far it turns down', () => {
    const c = new CompressorCore(SR);
    const out = new Float32Array(SR);
    const gr = new Float32Array(SR);
    // A quiet input, a loud sidechain: the input gets ducked.
    c.process([dc(-40, SR)], [out], params(), [dc(0, SR)], gr);
    expect(toDb(out[SR - 1])).toBeCloseTo(-40 - 15, 0);
    expect(gr[SR - 1]).toBeCloseTo(1 - 10 ** (-15 / 20), 2);
  });

  it('turns both sides of a stereo signal down together, by the louder one', () => {
    const c = new CompressorCore(SR);
    const [left, right] = [new Float32Array(SR), new Float32Array(SR)];
    c.process([dc(-8, SR), dc(-30, SR)], [left, right], params());
    expect(toDb(left[SR - 1])).toBeCloseTo(-17, 1);
    expect(toDb(right[SR - 1])).toBeCloseTo(-39, 1);
  });

  it('has four knobs, IN and SIDE first, and every knob patchable', () => {
    const rows = buildRows(getModule('compressor')!);
    expect(rows.slice(0, 2).map((r) => r.port?.id)).toEqual(['in', 'side']);
    const knobs = rows.filter((r) => r.param);
    expect(knobs.map((r) => r.param!.id)).toEqual(['threshold', 'ratio', 'attack', 'release']);
    expect(knobs.every((r) => r.port)).toBe(true);
  });
});

describe('upward compressor', () => {
  it('leaves loud signals alone and divides the distance below the threshold by the ratio', () => {
    expect(liftedLevel(-10, -30, 4)).toBe(-10);
    expect(liftedLevel(-50, -30, 4)).toBeCloseTo(-35);
  });

  it('has a most it turns up by, and leaves silence alone', () => {
    expect(liftedLevel(-60, 0, 20)).toBeCloseTo(-60 + MAX_LIFT);
    expect(liftedLevel(-100, -30, 4)).toBe(-100);
  });

  it('settles at the curve, and says how far up it is', () => {
    const c = new CompressorCore(SR, true);
    const [out, lift] = [new Float32Array(SR * 2), new Float32Array(SR * 2)];
    c.process([dc(-50, SR * 2)], [out], params({ threshold: -30 }), undefined, lift);
    expect(toDb(out[SR * 2 - 1])).toBeCloseTo(-35, 1);
    expect(lift[SR * 2 - 1]).toBeCloseTo(15 / MAX_LIFT, 2);
  });

  it('is not fooled by a loud low note crossing zero', () => {
    const c = new CompressorCore(SR, true);
    const tone = Float32Array.from({ length: SR }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 50 * i) / SR));
    const out = new Float32Array(SR);
    c.process([tone], [out], params({ threshold: -30, attack: 0.05, release: 0.28 }));
    expect(Math.abs(c.reduction)).toBeLessThan(0.1);
  });

  it('does not blast the first note after a gap', () => {
    const c = new CompressorCore(SR, true);
    c.process([new Float32Array(SR)], [new Float32Array(SR)], params({ threshold: -30 }));
    const out = new Float32Array(100);
    c.process([dc(-10, 100)], [out], params({ threshold: -30 }));
    expect(toDb(out[0])).toBeCloseTo(-10, 0);
  });
});
