import { describe, it, expect } from 'vitest';
import { alphabetical, sortName } from '../src/util.js';
import { SEED_TUNES } from '../src/data/tunes.js';

describe('alphabetizing names', () => {
  const sorted = (...names) => names.map((name) => ({ name })).sort(alphabetical).map((t) => t.name);

  it('leaves out a leading The, A or An', () => {
    expect(sorted('The Girl From Ipanema', 'A Night in Tunisia', 'Autumn Leaves', 'Half Nelson', 'An Affair to Remember', 'Footprints'))
      .toEqual(['An Affair to Remember', 'Autumn Leaves', 'Footprints', 'The Girl From Ipanema', 'Half Nelson', 'A Night in Tunisia']);
  });
  it('but not from words that only start that way, or a name that’s nothing else', () => {
    for (const n of ['Anthropology', 'Afro Blue', 'Theme for Ernie', 'There Will Never Be Another You', 'A', 'The', 'A-Train']) expect(sortName(n)).toBe(n);
  });
  it('nor do quote marks count', () => {
    expect(sortName('’Round Midnight')).toBe('Round Midnight');
    expect(sortName('The “A” Train')).toBe('A” Train');
    expect(sortName('…')).toBe('…');
  });
  it('puts the starting list in the order of its letters', () => {
    const letters = [...SEED_TUNES].sort(alphabetical).map((t) => sortName(t.name)[0].toUpperCase()).map((c) => (/\d/.test(c) ? '#' : c));
    expect(letters).toEqual([...letters].sort());
    expect(letters).toHaveLength(SEED_TUNES.length);
  });
});
