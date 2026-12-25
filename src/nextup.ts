import { store } from './store.js';
import { dateStr, daysBetween } from './dates.js';
import type { DateStr, Id, Item, Level, Next } from './types.js';

// What comes next for a tune or exercise: again in the next set, back in a week, or a rest. You say
// so in the wrap-up at the end of a session (ui/wrapup.ts, kept in state.wraps); what you don't
// change is worked out here from the log, the same way each time, with a few words on why. Today's
// set (plan.ts) goes by it.
//
// The idea: a few days on something, then a rest, then back to it for a few more. Days are days
// practiced, not calendar days.

export const SPELL_DAYS = 4; // this many days on something, and it's time for a rest
const MORE_DAYS = 3; // …or this many more, after saying Again at that point
const WEEK = 7;
// A rest, in days: the first one, by how well it's known; each later one longer than the last.
const REST: Record<Level, number> = { 0: 14, 1: 14, 2: 21, 3: 30 };
const LONGER = 1.6, LONGEST = 90;
// Again, but not played since: let go after this many days practiced without it, or this long.
const MISSED = 3, LAPSED = 14;
const A_WHILE = 30; // not played for this many days (or known, and never played here)

export interface Standing {
  /** What comes next, once it's played (or for one never played: null, unless you've said). */
  next: Next | null;
  /** What's filled in, if you don't say. */
  filled: Next | null;
  /** Whether you said so (in a wrap-up), rather than it being filled in. */
  said: boolean;
  /** Why it's filled in that way, in a few words: for the wrap-up. */
  why: string;
  /** The same for its card in a set after that: “Day 3”, “After 2 weeks”, “New”. */
  label: string;
  /** Wanted in the next set (Again, and not let go since). */
  again: boolean;
  /** For the rest: how far along its time away is (1: time to come back). */
  ready: number;
  /** Never played here. */
  fresh: boolean;
  /** How many times it's been taken up (a few days on it each), and the first day of the latest. */
  times: number;
  since: DateStr | null;
}

interface Played { dates: DateStr[]; rough: Set<DateStr> }

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
const span = (days: number) => (days < 14 ? plural(days, 'day') : plural(Math.round(days / 7), 'week'));

/** How many places the day's focus items of a type can take: all but one. (More of them take turns.) */
export function focusPlaces(type: Item['type']): number {
  const n = store.state.settings[type === 'tune' ? 'tunes' : 'exercises'] ?? 0;
  return n && Math.max(1, n - 1);
}

/**
 * How things stand, as of the log up to a day: today (for the wrap-up), or before it (for today's
 * set, so its cards say the same before and after they're played). Ask it about each item.
 */
export function standings({ beforeToday = false } = {}): (t: Item) => Standing {
  const today = dateStr();
  const { log, wraps, items } = store.state;
  const played = new Map<Id, Played>();
  const practiced = new Set<DateStr>();
  for (const e of [...log].sort((a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0))) {
    if (beforeToday && e.date >= today) continue;
    practiced.add(e.date);
    if (e.warmup) continue; // (played for a tune, not for itself)
    const p = played.get(e.itemId) ?? played.set(e.itemId, { dates: [], rough: new Set() }).get(e.itemId)!;
    if (p.dates.at(-1) !== e.date) p.dates.push(e.date);
    if (e.rating === 'rough') p.rough.add(e.date);
    else p.rough.delete(e.date); // (the day's last word)
  }
  const days = [...practiced].sort();
  const dayNo = new Map(days.map((d, i) => [d, i]));
  const said = new Map<Id, Map<DateStr, Next>>();
  for (const w of wraps) {
    if (beforeToday && w.date >= today) continue;
    for (const [id, next] of Object.entries(w.next)) (said.get(id) ?? said.set(id, new Map()).get(id)!).set(w.date, next);
  }
  const focused = { tune: 0, exercise: 0 };
  for (const t of items) if (t.focus) focused[t.type]++;

  // The days in a row up to the last one it was played: one missed is let by, a long gap isn't.
  const spells = (dates: DateStr[]): DateStr[][] => {
    const out: DateStr[][] = [];
    for (const d of dates) {
      const prev = out.at(-1)?.at(-1);
      if (prev && dayNo.get(d)! - dayNo.get(prev)! <= 2 && daysBetween(prev, d) <= WEEK) out.at(-1)!.push(d);
      else out.push([d]);
    }
    return out;
  };

  return (t) => {
    const p = played.get(t.id);
    const mine = said.get(t.id);
    const last = p?.dates.at(-1) ?? null;
    const lastSaid = mine && [...mine.keys()].sort().at(-1);
    const saidNext = lastSaid && (!last || lastSaid >= last) ? mine!.get(lastSaid)! : null;
    if (!last && !saidNext) {
      return { next: null, filled: null, said: false, why: '', label: t.level ? 'Been a while' : 'New', again: false, ready: t.level ? 2 : 0, fresh: true, times: 0, since: null };
    }
    const runs = p ? spells(p.dates) : [];
    const run = runs.at(-1) ?? [];
    const n = run.length;

    // Filled in: from the days on it, how it went, and how well it's known.
    let limit = SPELL_DAYS;
    run.forEach((d, i) => { if (i + 1 >= limit && mine?.get(d) === 'again') limit = i + 1 + MORE_DAYS; });
    const strict = n > 0 && dayNo.get(run[n - 1])! - dayNo.get(run[0])! === n - 1;
    const inARow = strict ? `${n} days in a row` : `Day ${n}`;
    const turns = t.focus && focused[t.type] > focusPlaces(t.type); // (more focus ones than places)
    let next: Next = 'again', why: string;
    if (!last) why = '';
    else if (t.focus && !turns) why = 'Focus';
    else if (n >= limit) { next = 'rest'; why = inARow; }
    else if (p!.rough.has(last)) why = last === today ? 'Rough today' : 'Rough last time';
    else if (t.level >= 2 && !t.focus) { next = 'rest'; why = 'You know this one'; }
    else if (n > 1) why = inARow;
    else if (runs.length > 1) why = `Back after ${span(daysBetween(runs.at(-2)!.at(-1)!, last))}`;
    else why = t.level ? 'First day on it' : 'New';
    const filled = last ? next : null;
    if (saidNext) next = saidNext;

    const from = saidNext && lastSaid! > (last ?? '') ? lastSaid! : last!;
    const since = daysBetween(from, today);
    const missed = days.filter((d) => d > from && d < today).length;
    const again = next === 'again' && missed < MISSED && since <= LAPSED;
    const wait = next === 'week' ? WEEK : Math.min(LONGEST, REST[t.level] * LONGER ** Math.max(0, runs.length - 1));
    const away = last ? daysBetween(last, today) : 0;
    return {
      next, filled, said: !!saidNext, why, again, ready: since / wait, fresh: !last, times: runs.length, since: run[0] ?? null,
      label: !last ? (t.level ? 'Been a while' : 'New') : again ? `Day ${n + 1}` : away >= 60 ? 'Been a while' : away < 2 ? 'Played yesterday' : `After ${span(away)}`,
    };
  };
}

/** Not played for a good while: a tune or exercise played here before, or known and never played. */
export function beenAWhile(t: Item, last: DateStr | null | undefined): boolean {
  return last ? daysBetween(last, dateStr()) >= A_WHILE : t.level >= 1;
}

/** What a wrap-up asks about: what was played today, in order (not Always exercises, nor warm-ups). */
export function wrapItems(): Item[] {
  const ids = new Set(store.state.log.filter((e) => e.date === dateStr() && !e.warmup).sort((a, b) => (a.at || 0) - (b.at || 0)).map((e) => e.itemId));
  return [...ids].map((id) => store.state.items.find((t) => t.id === id)).filter((t): t is Item => !!t && !(t.type === 'exercise' && t.always));
}

/** Said (in a wrap-up, or to the assistant) for an item, today; null: as it's filled in. */
export function sayNext(id: Id, next: Next | null): void {
  const { wraps } = store.state, date = dateStr();
  let w = wraps.find((x) => x.date === date);
  if (!w) wraps.push((w = { date, next: {} }));
  if (next) w.next[id] = next;
  else delete w.next[id];
}
