import { describe, it, expect } from 'vitest';
import { timeOf, barAt, bounds, loopAt, sizes, nudge, firstGrid, recount, guessBars, placeOf, leadTime, tappedGrid, countFrom } from '../src/loops.js';

// A 12-bar chorus from 10 s to 34 s: 2 seconds a bar.
const g = firstGrid(10, 34, 12, 12);
const near = (xs) => xs.map((x) => expect.closeTo(x, 6));
const lines = (grid, ...bars) => bars.map((b) => timeOf(grid, b));

describe('loops in a recording', () => {
  it('the next choruses follow from the first, and go back before it', () => {
    expect(lines(g, 0, 12, 24, 36, 1, -2)).toEqual(near([10, 34, 58, 82, 12, 6]));
    expect([9.9, 10, 11.9, 12, 34, 59].map((t) => barAt(g, t))).toEqual([-1, 0, 0, 1, 12, 24]);
  });
  it('a chorus divides into four bars, two, one; the sizes offered fit it', () => {
    expect(loopAt(g, 5, 12)).toEqual({ from: 0, bars: 12 });
    expect(loopAt(g, 5, 4)).toEqual({ from: 4, bars: 4 });
    expect(loopAt(g, 17, 2)).toEqual({ from: 16, bars: 2 });
    expect(loopAt(g, -1, 4)).toEqual({ from: -4, bars: 4 });
    expect(loopAt({ chorus: 36, marks: [] }, 33, 8)).toEqual({ from: 32, bars: 4 }); // (what's left of it)
    expect(sizes(12)).toEqual([1, 2, 4, 8, 12]);
    expect(sizes(32)).toEqual([1, 2, 4, 8, 16, 32]);
  });

  describe('moving a bound', () => {
    it('the end of the first chorus: the ones after go by its new length', () => {
      const m = nudge(g, { from: 0, bars: 12 }, 'end', 0.6, true);
      expect(lines(m, 0, 12, 24, 36)).toEqual(near([10, 34.6, 59.2, 83.8]));
    });
    it('with the rest: everything after moves as far, and nothing before', () => {
      const two = nudge(nudge(g, { from: 12, bars: 12 }, 'end', 0, true), { from: 24, bars: 12 }, 'end', 1, true); // (marked: 0 12 24 36)
      const m = nudge(two, { from: 12, bars: 12 }, 'end', -0.5, true);
      expect(lines(m, 0, 6, 12, 24, 36)).toEqual(near([10, 22, 34, 57.5, 82.5]));
      const s = nudge(two, { from: 12, bars: 12 }, 'start', 0.3, true);
      expect(lines(s, 0, 12, 24, 36)).toEqual(near([10, 34.3, 58.3, 83.3]));
    });
    it('only this one: the next bound stays', () => {
      const m = nudge(g, { from: 0, bars: 4 }, 'end', 0.2, false);
      expect(lines(m, 0, 4, 8, 12, 24)).toEqual(near([10, 18.2, 26, 34, 58]));
      const s = nudge(g, { from: 4, bars: 4 }, 'start', -0.2, false);
      expect(lines(s, 0, 4, 8, 12)).toEqual(near([10, 17.8, 26, 34]));
      // The bars in between share it out.
      expect(lines(m, 2, 6)).toEqual(near([14.1, 22.1]));
    });
    it('the loop’s other bound never moves with it, even one that was only worked out', () => {
      const four = { from: 4, bars: 4 };
      for (const rest of [true, false]) expect(bounds(nudge(g, four, 'end', 0.4, rest), four)).toEqual(near([18, 26.4]));
      expect(bounds(nudge(g, four, 'start', 0.4, false), four)).toEqual(near([18.4, 26]));
      expect(bounds(nudge(g, four, 'start', 0.4, true), four)).toEqual(near([18.4, 26.4])); // (the rest goes along)
    });
    it('a bound shared by loops of different sizes is moved for all of them', () => {
      const m = nudge(g, { from: 6, bars: 2 }, 'end', 0.25, false);
      expect(bounds(m, { from: 4, bars: 4 })[1]).toBeCloseTo(26.25);
      expect(bounds(m, { from: 8, bars: 1 })[0]).toBeCloseTo(26.25);
    });
    it('can’t go past the next one, or before the start', () => {
      expect(timeOf(nudge(g, { from: 0, bars: 4 }, 'end', 99, false), 4)).toBeLessThan(26);
      expect(timeOf(nudge(g, { from: 0, bars: 4 }, 'end', -99, true), 4)).toBeGreaterThan(10);
      expect(timeOf(nudge(g, { from: 0, bars: 12 }, 'start', -99, false), 0)).toBe(0);
      const marks = nudge(g, { from: 0, bars: 4 }, 'end', 99, false).marks;
      expect(marks.every((m, i) => !i || m.at > marks[i - 1].at)).toBe(true);
    });
    it('nudged a hundred times there and back, it’s where it was', () => {
      let m = g; const l = { from: 4, bars: 2 };
      for (let i = 0; i < 100; i++) m = nudge(m, l, 'end', i < 50 ? 0.01 : -0.01, true);
      expect(lines(m, 0, 4, 6, 12)).toEqual(near([10, 18, 22, 34]));
      expect(m.marks.length).toBeLessThan(6);
    });
  });

  it('counted again: the same stretch is another number of bars', () => {
    const { grid, loop } = recount(firstGrid(10, 58, 24, 24), { from: 0, bars: 24 }, 32);
    expect(loop).toEqual({ from: 0, bars: 32 });
    expect(grid.chorus).toBe(32);
    expect(lines(grid, 0, 32, 64)).toEqual(near([10, 58, 106]));
    const part = recount(firstGrid(10, 18, 4, 32), { from: 0, bars: 4 }, 8); // (only part of a chorus)
    expect(part.grid.chorus).toBe(32);
  });
  it('guesses how many bars, from the tune’s form and how long it is', () => {
    expect(guessBars(48, 32)).toBe(32);
    expect(guessBars(20, 12)).toBe(12);
    expect(guessBars(8, 32)).toBe(8);
    expect(guessBars(1.5, 32)).toBe(1);
    expect(guessBars(200, 32)).toBe(64);
  });
  it('the bar before leads in, as far as there is one', () => {
    expect(leadTime(g, { from: 4, bars: 4 })).toBeCloseTo(16);
    expect(leadTime(g, { from: 0, bars: 12 })).toBeCloseTo(8);
    expect(leadTime(firstGrid(1, 25, 12, 12), { from: 0, bars: 4 })).toBe(0);
  });
  describe('the bars, tapped along to', () => {
    it('evenly spaced, near to all the taps', () => {
      const t = tappedGrid([5.03, 6.98, 9.02, 10.97, 13.01], 32);
      expect(t.chorus).toBe(32);
      expect(timeOf(t, 1) - timeOf(t, 0)).toBeCloseTo(2, 1);
      expect(Math.abs(timeOf(t, 0) - 5)).toBeLessThan(0.03);
      expect(Math.abs(timeOf(t, 4) - 13)).toBeLessThan(0.03);
    });
    it('one missed is allowed for; too few, or a double tap, aren’t enough', () => {
      expect(lines(tappedGrid([5, 7, 11, 13], 32), 1, 4)).toEqual(near([7, 13]));
      expect(tappedGrid([5, 7], 32)).toBe(null);
      expect(tappedGrid([5, 5.1, 5.2], 32)).toBe(null);
    });
    it('choruses can be counted from another bar', () => {
      const m = countFrom(g, 4);
      expect(lines(m, 0, -4, 8)).toEqual(near([18, 10, 34]));
    });
  });
  it('says where a loop is', () => {
    expect(placeOf(g, { from: 0, bars: 12 })).toBe('Chorus 1');
    expect(placeOf(g, { from: 16, bars: 4 })).toBe('Chorus 2 · bars 5–8');
    expect(placeOf(g, { from: 23, bars: 1 })).toBe('Chorus 2 · bar 12');
    expect(placeOf(g, { from: -4, bars: 4 })).toBe('Before the first chorus · bars 9–12');
  });
});
