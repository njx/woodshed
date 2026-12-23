import type { DateStr, LongTone } from './types.js';

// Long tones over time (see tuning.ts, which times them, and commands/tuner.ts): for a note, the
// longest each day it was played, for seeing whether they're getting longer.

/** The days (oldest first) a note was held as a long tone since a day, each with its longest, and how many. */
export function longestByDay(tones: LongTone[], midi: number, since: DateStr = ''): { date: DateStr; ms: number; count: number }[] {
  const days = new Map<DateStr, { date: DateStr; ms: number; count: number }>();
  for (const t of tones) {
    if (t.midi !== midi || t.date < since) continue;
    const d = days.get(t.date) ?? days.set(t.date, { date: t.date, ms: 0, count: 0 }).get(t.date)!;
    d.ms = Math.max(d.ms, t.ms);
    d.count++;
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}
