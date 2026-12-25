import { store } from './store.js';
import { todaysEntry, latestPerDay } from './practice.js';
import type { Exercise, Item, LogEntry } from './types.js';

// Working tempo per tune or exercise (t.tempo, in quarter-note BPM) and an optional goal
// (t.goalTempo). Each logged session records the tempo it was played at (entry.bpm).
export const MIN_BPM = 30;
export const MAX_BPM = 300;
export const clampBpm = (b: number): number => Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(b)));

// Up about 5% (at least 2); down to the next multiple of 5 below (120 → 115, 123 → 120).
export const stepUp = (b: number, goal?: number | null): number => {
  const next = clampBpm(b + Math.max(2, Math.round(b * 0.05)));
  return goal && b < goal ? Math.min(next, goal) : next;
};
export const stepDown = (b: number): number => clampBpm(Math.ceil(b / 5) * 5 - 5);

// A few days in a row at the working tempo without a rough one, or solid twice: speed up. Rough once:
// slow down.
export const DAYS_TO_SPEED_UP = 3;
export const SOLID_TO_SPEED_UP = 2;

// Change the working tempo. Sessions before this no longer count toward suggestions.
// Adjusting it while practicing (e.g. on the metronome) also updates today's session;
// accepting a suggestion (nextTime) is for next time, so today's session keeps its tempo.
export function setTempo(t: Item, bpm: number | null | undefined, { nextTime = false } = {}): void {
  t.tempo = bpm == null ? null : clampBpm(bpm);
  const e = todaysEntry(t.id);
  if (e && t.tempo && !nextTime) {
    e.bpm = t.tempo;
    t.tempoSetAt = Math.min(Date.now(), e.at || Date.now()); // today's session still counts
  } else {
    t.tempoSetAt = Date.now();
  }
}

// Scale and arpeggio exercises practiced in keys keep a tempo for each key (concert root): the
// last one set for it. A key without one yet starts at the exercise's tempo, which follows the
// last one set for any key. (No suggestions to speed up or slow down for these yet: a session's
// rating is for all its keys.)
export const tempoByKey = (t: Item): t is Exercise =>
  t.type === 'exercise' && (t.category === 'scale' || t.category === 'arpeggio') && t.keyMode !== 'none' && !t.fromTune && !t.tunesOnly;
export const keyTempo = (t: Item, root: number): number | null => (tempoByKey(t) ? t.keyTempos?.[root % 12] : undefined) ?? t.tempo ?? null;
export function setKeyTempo(t: Exercise, root: number, bpm: number, { nextTime = false } = {}): void {
  const r = root % 12, b = clampBpm(bpm);
  t.keyTempos = { ...t.keyTempos, [r]: b };
  setTempo(t, b, { nextTime });
  // Today's session in that key: at this tempo.
  const e = todaysEntry(t.id);
  if (e?.keys?.includes(r) && !nextTime) e.keyBpm = e.keys.map((k, i) => (k === r ? b : e.keyBpm?.[i] ?? null));
}

export function tempoSuggestion(t: Item, log: LogEntry[] = store.state.log) {
  if (!t.tempo || tempoByKey(t)) return null;
  const recent = latestPerDay(log
    // (Not counting plays as a warm-up: those were at the tune's tempo.)
    .filter((e) => e.itemId === t.id && !e.warmup && e.bpm === t.tempo && (e.at || 0) >= (t.tempoSetAt || 0))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0)));
  if (!recent.length) return null;
  if (recent[0].rating === 'rough') {
    const to = stepDown(t.tempo);
    return to < t.tempo ? { to, up: false, text: `Rough at ${t.tempo} bpm — slow down to ${to}?` } : null;
  }
  const solids = recent.slice(0, SOLID_TO_SPEED_UP);
  const solid = solids.length === SOLID_TO_SPEED_UP && solids.every((e) => e.rating === 'solid');
  const good = recent.slice(0, DAYS_TO_SPEED_UP);
  if (solid || (good.length === DAYS_TO_SPEED_UP && good.every((e) => e.rating !== 'rough'))) {
    if (t.goalTempo && t.tempo >= t.goalTempo) {
      if (!solid && recent.length > DAYS_TO_SPEED_UP) return null; // (said once)
      return { to: null, up: true, done: true, text: `${solid ? 'Solid' : `${DAYS_TO_SPEED_UP} good days`} at your goal of ${t.goalTempo} bpm 🎉` };
    }
    const to = stepUp(t.tempo, t.goalTempo);
    return { to, up: true, text: `${solid ? 'Solid twice' : `${DAYS_TO_SPEED_UP} good days`} at ${t.tempo} bpm — try ${to}?` };
  }
  return null;
}

// Tap tempo: BPM from recent tap times (ms). Taps more than 2 seconds apart start over.
export function tapBpm(taps: number[]): number | null {
  const recent: number[] = [];
  for (let i = taps.length - 1; i > 0 && recent.length < 4; i--) {
    const gap = taps[i] - taps[i - 1];
    if (gap > 2000) break;
    recent.push(gap);
  }
  if (!recent.length) return null;
  return clampBpm(60000 / (recent.reduce((a, b) => a + b, 0) / recent.length));
}
