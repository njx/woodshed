import type { DateStr, LongTone } from './types.js';

// Long tones over time (see tuning.ts, which times them, and commands/tuner.ts): for a note, each
// day it was played, for seeing whether they're getting longer and steadier.

/** A day's long tones on a note: the longest (ms), how many, and their average steadiness score (null if none has one). */
export interface ToneDay { date: DateStr; ms: number; count: number; steady: number | null }

/** The days (oldest first) a note was held as a long tone, since a day. */
export function toneDays(tones: LongTone[], midi: number, since: DateStr = ''): ToneDay[] {
  const days = new Map<DateStr, LongTone[]>();
  for (const t of tones) {
    if (t.midi !== midi || t.date < since) continue;
    (days.get(t.date) ?? days.set(t.date, []).get(t.date)!).push(t);
  }
  return [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, ts]) => {
    const scores = ts.flatMap((t) => (t.steady ? [t.steady.score] : []));
    return { date, ms: Math.max(...ts.map((t) => t.ms)), count: ts.length, steady: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null };
  });
}

/** A note's long tones on a day, in the order they were played. */
export function tonesOn(tones: LongTone[], midi: number, date: DateStr): LongTone[] {
  return tones.filter((t) => t.midi === midi && t.date === date).sort((a, b) => a.at - b.at);
}
