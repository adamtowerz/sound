import { describe, expect, it } from 'vitest';
import type { TLShape } from 'tldraw';
import { audioFocus, hasNode, holdsAudioFocus } from './audioFocus';

const module = (id: string, inside?: TLShape[]) =>
  ({ id, type: 'module', props: { moduleType: inside ? 'macro' : 'filter', params: {}, macro: inside && { name: 'M', shapes: inside, bindings: [] } } }) as unknown as TLShape;

describe('audio focus', () => {
  const shapes = [module('a'), module('m', [module('b'), module('n', [module('c')])]), { id: 'w', type: 'wire' } as unknown as TLShape, { id: 'g', type: 'group' } as unknown as TLShape];
  const has = (id: string) => hasNode((s) => shapes.find((x) => x.id === s), id);

  it('finds modules on the canvas and at any depth in macros', () => {
    expect(['a', 'm', 'm/b', 'm/n', 'm/n/c'].map(has)).toEqual([true, true, true, true, true]);
    expect(has('g')).toBe(true);
    expect(['g/a', 'x', 'w', 'b', 'a/b', 'm/c', 'm/n/b'].map(has)).toEqual([false, false, false, false, false, false, false]);
  });

  it('knows which macros the focused module is in', () => {
    audioFocus.set('m/n/c');
    expect(['m', 'm/n', 'm/n/c', 'a'].map(holdsAudioFocus)).toEqual([true, true, false, false]);
    audioFocus.set(null);
    expect(holdsAudioFocus('m')).toBe(false);
  });
});
