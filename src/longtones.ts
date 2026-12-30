import type { DateStr, LongTone } from './types.js';

// Long tones over time (see tuning.ts, which times them, and commands/tuner.ts): for a note, each
// day it was played, for seeing whether they're getting longer and steadier.

/**
 * A day's long tones on a note: the longest (ms), how many, and on average, their steadiness score, drift and
 * wobble in cents, and how uneven their volume was in dB (null if none has them). Drift is start to end:
 * − is falling.
 */
export interface ToneDay { date: DateStr; ms: number; count: number; steady: number | null; drift: number | null; wobble: number | null; spread: number | null }

/** The days (oldest first) a note was held as a long tone, since a day. */
export function toneDays(tones: LongTone[], midi: number, since: DateStr = ''): ToneDay[] {
  const days = new Map<DateStr, LongTone[]>();
  for (const t of tones) {
    if (t.midi !== midi || t.date < since) continue;
    (days.get(t.date) ?? days.set(t.date, []).get(t.date)!).push(t);
  }
  return [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, ts]) => {
    const spreads = ts.flatMap((t) => t.loud?.spread ?? []);
    const measured = ts.flatMap((t) => t.steady ?? []);
    const mean = (k: 'score' | 'drift' | 'wobble') => (measured.length ? Math.round(measured.reduce((n, s) => n + s[k], 0) / measured.length) || 0 : null);
    return { date, ms: Math.max(...ts.map((t) => t.ms)), count: ts.length, steady: mean('score'), drift: mean('drift'), wobble: mean('wobble'),
      spread: spreads.length ? Math.round((spreads.reduce((a, b) => a + b, 0) / spreads.length) * 10) / 10 : null };
  });
}

/** A note's long tones on a day, in the order they were played. */
export function tonesOn(tones: LongTone[], midi: number, date: DateStr): LongTone[] {
  return tones.filter((t) => t.midi === midi && t.date === date).sort((a, b) => a.at - b.at);
}
