import { describe, it, expect } from 'vitest';
import { rekey, abcKey, homeShift, buildAbc } from '../src/abc.js';

describe('a lick written in its own key', () => {
  it('names keys for ABC, with the key signature', () => {
    expect([0, 10, 21, 18, 13].map(abcKey)).toEqual(['C', 'Bb', 'Am', 'F#m', 'C#m']);
    expect(buildAbc('A2', { key: 10 })).toContain('K:FMix'); // (B♭'s signature, as a mode abcjs moves to the app's spelling)
  });
  it('keeps every note’s pitch when the key signature changes', () => {
    expect(rekey('B c d e | B2', 0, 5)).toBe('=B c d e | =B2'); // C → F: B natural stays natural
    expect(rekey('_B c ^F B | F', 0, 5)).toBe('B c ^F B | F'); // B♭ written into F's signature
    expect(rekey('B F', 5, 0)).toBe('_B F'); // F → C: B was B♭
    expect(rekey('"Bb7"B A', 0, 21)).toBe('"Bb7"B A'); // C → A minor: same signature, untouched
  });
  it('shifts from its own key to the key shown', () => {
    expect(homeShift(2, 21)).toBe(5); // A minor → D minor: up a 4th
    expect(homeShift(0, 0)).toBe(0);
  });
});

describe('the notation editor: notes nearest the one before', async () => {
  const { lastNote, nearestOctave, moveLastNote } = await import('../src/abc.js');
  it('puts a note in the octave nearest the last one', () => {
    expect(nearestOctave('C', lastNote('A B'))).toBe(5); // B up to C
    expect(nearestOctave('B', lastNote('c'))).toBe(4); // C down to B
    expect(nearestOctave('G', lastNote('"Dm7"d2 ^f'))).toBe(5);
    expect(nearestOctave('E', null)).toBe(4);
    expect(nearestOctave('F', lastNote("b'"))).toBe(6);
  });
  it('moves the last note up or down an octave', () => {
    expect(moveLastNote('C D E2', 1)).toEqual({ text: 'C D e2', delta: 0, octave: 5 });
    expect(moveLastNote('^c', 1).text).toBe("^c'");
    expect(moveLastNote('C', -1).text).toBe('C,');
    expect(moveLastNote('"Cmaj7"', 1)).toBe(null); // no note
  });
});

describe('chord symbols as written by hand', async () => {
  const { parseChord, chordFamily } = await import('../src/chords.js');
  it('reads Δ, ^, M, -, ø, h and ° as maj, minor, half-diminished and diminished', () => {
    const fam = (s) => chordFamily(parseChord(s).q);
    expect(['CΔ7', 'C^7', 'CM7', 'CΔ', 'Cmaj7'].map(fam)).toEqual(Array(5).fill('maj7'));
    expect(['D-7', 'Dm7', 'Dmin7'].map(fam)).toEqual(Array(3).fill('m7'));
    expect(['Bø7', 'Bø', 'Bh7', 'Bm7b5', 'B-7b5'].map(fam)).toEqual(Array(5).fill('m7b5'));
    expect(['B°7', 'Bo7', 'Bdim7'].map(fam)).toEqual(Array(3).fill('dim7'));
    expect(fam('Cm(maj7)')).toBe('mMaj7');
  });
});

describe('chords in notation, timed', async () => {
  const { chordTimes } = await import('../src/abc.js');
  it('gives each chord symbol the beats of the notes under it', () => {
    const t = chordTimes('"Dm7"D E F A "G7"G A B d | "Cmaj7"c8 |');
    expect(t.map((c) => [c.family, c.beats])).toEqual([['m7', 2], ['dom7', 2], ['maj7', 4]]);
    expect(chordTimes('"Dm7"d2 "Dm9"f2 z4 | "G7"(3BcB A2 z2 |').map((c) => c.beats)).toEqual([4, 3]);
    expect(chordTimes('C D "^swing" E F')).toEqual([]);
  });
});

describe('chord times with notes together and inline fields', async () => {
  const { chordTimes } = await import('../src/abc.js');
  it('counts [DFA]4 once and skips [K:…]', () => {
    expect(chordTimes('"Dm7"[DFA]4 [DFA]4|"G7"G8|').map((c) => c.beats)).toEqual([4, 4]);
    expect(chordTimes('"Dm7"[K:Bb]B2 b2 z4|').map((c) => c.beats)).toEqual([4]);
  });
});

describe('chord times with a pickup', async () => {
  const { chordTimes } = await import('../src/abc.js');
  it('leave the pickup out, so the chords fall in whole bars (a chord on it carries on into bar 1)', () => {
    // Two eighths before the first bar: not given to the first chord.
    expect(chordTimes('G A | "Dm7"F4 "G7"E4 | "Cmaj7"c8 |').map((c) => [c.family, c.beats])).toEqual([['m7', 2], ['dom7', 2], ['maj7', 4]]);
    // A chord symbol on the pickup, and bar 1 without one: it's bar 1's.
    expect(chordTimes('"G7"B c | d8 | "Cmaj7"c8 |').map((c) => [c.family, c.beats])).toEqual([['dom7', 4], ['maj7', 4]]);
    // In 3/4.
    expect(chordTimes('D | "Gm7"G6 | "C7"E6 |', '3/4').map((c) => c.beats)).toEqual([3, 3]);
    // A first bar that's whole isn't a pickup.
    expect(chordTimes('"Dm7"D2 E2 F2 A2 | "G7"G8 |').map((c) => c.beats)).toEqual([4, 4]);
  });
});
