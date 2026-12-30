import { describe, it, expect } from 'vitest';
import { toneDays, tonesOn } from '../src/longtones.js';

describe('long tones over time', () => {
  const steady = (score) => ({ avg: 0, drift: 0, wobble: 0, score });
  const t = (date, midi, ms, at = 0, score) => ({ id: `${date}${midi}${ms}`, date, at, midi, ms, ...(score != null ? { steady: steady(score) } : {}) });
  const tones = [t('2026-12-20', 58, 12000, 2, 80), t('2026-12-18', 58, 9000), t('2026-12-20', 58, 15000, 1, 71), t('2026-12-20', 62, 30000), t('2026-12-10', 58, 5000, 0, 60)];
  it('gives each day for one note, oldest first: its longest, how many, and their average steadiness', () => {
    expect(toneDays(tones, 58)).toEqual([
      { date: '2026-12-10', ms: 5000, count: 1, steady: 60, drift: 0, wobble: 0, spread: null },
      { date: '2026-12-18', ms: 9000, count: 1, steady: null, drift: null, wobble: null, spread: null }, // (from before steadiness)
      { date: '2026-12-20', ms: 15000, count: 2, steady: 76, drift: 0, wobble: 0, spread: null },
    ]);
  });
  it('from a day on', () => {
    expect(toneDays(tones, 58, '2026-12-18').map((d) => d.date)).toEqual(['2026-12-18', '2026-12-20']);
    expect(toneDays(tones, 60)).toEqual([]);
  });
  it('a day’s tries on a note, in order', () => {
    expect(tonesOn(tones, 58, '2026-12-20').map((x) => x.ms)).toEqual([15000, 12000]);
  });
  it('averages each day’s drift and wobble', () => {
    const at = (drift, wobble) => ({ id: `${drift}`, date: '2026-12-20', at: 0, midi: 58, ms: 4000, steady: { avg: 0, drift, wobble, score: 50 } });
    expect(toneDays([at(-12, 3), at(-5, 6), at(2.5, 3)], 58)).toMatchObject([{ drift: -5, wobble: 4 }]);
    const loud = (spread) => ({ id: `${spread}`, date: '2026-12-20', at: 0, midi: 58, ms: 4000, loud: { avg: -20, spread, curve: [0, 0] } });
    expect(toneDays([loud(1), loud(2.3), at(1, 1)], 58)[0].spread).toBe(1.7);
  });
});
