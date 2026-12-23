import { describe, it, expect } from 'vitest';
import { longestByDay } from '../src/longtones.js';

describe('long tones over time', () => {
  const t = (date, midi, ms) => ({ id: `${date}${midi}${ms}`, date, at: 0, midi, ms });
  const tones = [t('2026-12-20', 58, 12000), t('2026-12-18', 58, 9000), t('2026-12-20', 58, 15000), t('2026-12-20', 62, 30000), t('2026-12-10', 58, 5000)];
  it('gives the longest each day for one note, oldest first, and how many', () => {
    expect(longestByDay(tones, 58)).toEqual([
      { date: '2026-12-10', ms: 5000, count: 1 },
      { date: '2026-12-18', ms: 9000, count: 1 },
      { date: '2026-12-20', ms: 15000, count: 2 },
    ]);
  });
  it('from a day on', () => {
    expect(longestByDay(tones, 58, '2026-12-18').map((d) => d.date)).toEqual(['2026-12-18', '2026-12-20']);
    expect(longestByDay(tones, 60)).toEqual([]);
  });
});
