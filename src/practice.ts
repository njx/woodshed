import { store } from './store.js';
import { LEVELS, DAYS_TO_FAMILIAR, TIMES_TO_PROFICIENT, CALM_DAYS, SOLID_TO_LEVEL_UP, ROUGH_TO_LEVEL_DOWN } from './constants.js';
import { standings } from './nextup.js';
import { dateStr } from './dates.js';
import { uid } from './util.js';
import { entryKeys } from './keystats.js';
import { tempoByKey, keyTempo } from './tempo.js';
import type { DateStr, Id, Item, ItemStats, Level, LogEntry, PlanItem, Rating } from './types.js';

// A plan item, or as much of one as identifies its log entry.
type PlanRef = Pick<PlanItem, 'itemId'> & { pid?: Id };

export const itemById = (id: Id): Item | undefined => store.state.items.find((t) => t.id === id);

// Per-item totals from the practice log:
//   { count, last, keys: [keys played, oldest first], keyLast: { root: last date in that key } }
export function itemStats(): Map<Id, ItemStats> {
  const stats = new Map<Id, ItemStats>();
  const lastDay = new Map<Id, DateStr>();
  const log = [...store.state.log].sort((a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0));
  for (const e of log) {
    let s = stats.get(e.itemId);
    if (!s) stats.set(e.itemId, (s = { count: 0, last: null, keys: [], keyLast: {}, types: [], days: 0, ratings: [] }));
    s.count++;
    if (!e.warmup) {
      if (lastDay.get(e.itemId) === e.date) s.ratings.pop(); // (the day's last word)
      else s.days++;
      lastDay.set(e.itemId, e.date);
      s.ratings.push(e.rating);
    }
    if (!s.last || e.date > s.last) s.last = e.date;
    if (e.types) s.types.push(...e.types);
    for (const k of entryKeys(e)) {
      s.keys.push(k);
      s.keyLast[k % 12] = e.date;
    }
  }
  return stats;
}

// ---------- Logging ----------

export function todaysEntry(itemId: Id): LogEntry | undefined {
  const today = dateStr();
  return store.state.log.find((e) => e.itemId === itemId && e.date === today);
}
export function isPlayedToday(itemId: Id): boolean {
  return !!todaysEntry(itemId);
}

// An exercise can be in today's set more than once (a warm-up before two tunes), so each plan
// item has an id (pid) and its log entry records it. A plan item's entry: the one logged from it,
// else one logged for the same item outside the set (from its details, or before pids).
export function planEntry(it: PlanRef): LogEntry | null {
  const today = dateStr();
  const mine = store.state.log.filter((e) => e.itemId === it.itemId && e.date === today);
  const inPlan = (pid: Id) => store.state.plan?.items.some((i) => i.pid === pid);
  return mine.find((e) => it.pid && e.pid === it.pid) || mine.find((e) => !e.pid || !inPlan(e.pid)) || null;
}
const entryFor = (itemId: Id, planItem: Partial<PlanItem> | null | undefined) => (planItem?.pid ? planEntry({ ...planItem, itemId }) : todaysEntry(itemId));
export const isPlanItemPlayed = (it: PlanRef): boolean => !!planEntry(it);

// The tempo an item's played at: its working tempo (a scale or arpeggio's in the key, given one), or
// a warm-up's own (it starts at its tune's warm-up tempo, or the tune's own tempo; then changing one
// doesn't change the other).
export const warmupTempo = (tune: Item): number | null => (tune.type === 'tune' && tune.warmupTempo) || tune.tempo || null;
export function playTempo(t: Item, planItem?: Partial<PlanItem> | null, root?: number | null): number | null {
  const tune = planItem?.warmup ? itemById(planItem.warmup) : null;
  if (tune) return planItem!.tempo || warmupTempo(tune);
  return root != null ? keyTempo(t, root) : t.tempo || null; // (in a key: a scale or arpeggio's tempo in it)
}

export function markPlayed(itemId: Id, planItem?: Partial<PlanItem> | null): void {
  if (entryFor(itemId, planItem)) return;
  const t = itemById(itemId);
  if (!t) return;
  const entry: LogEntry = {
    id: uid(), date: dateStr(), itemId, at: Date.now(),
    ...(planItem?.pid ? { pid: planItem.pid } : {}),
    key: planItem?.key ?? null, alt: !!planItem?.alt, shift: planItem?.shift ?? null,
    ...(planItem?.keys?.length ? { keys: [...planItem.keys] } : {}),
    ...(planItem?.types?.length ? { types: [...planItem.types] } : {}),
    ...(planItem?.prog ? { progName: planItem.prog.name } : {}),
    ...(planItem?.how ? { how: planItem.how } : {}),
    rating: 'ok',
    ...(playTempo(t, planItem) ? { bpm: playTempo(t, planItem) } : {}),
    // A scale or arpeggio: its tempo in each key.
    ...(tempoByKey(t) && !planItem?.warmup && planItem?.keys?.length && planItem.keys.some((k) => keyTempo(t, k)) ? { keyBpm: planItem.keys.map((k) => keyTempo(t, k)) } : {}),
    ...(planItem?.warmup ? { warmup: planItem.warmup } : {}), // played as a warm-up for that tune
  };
  store.state.log.push(entry);
}
export function rate(itemId: Id, rating: Rating, planItem: Partial<PlanItem> | null = null): void {
  const e = entryFor(itemId, planItem);
  if (e) e.rating = rating;
}
// Deletes a tune or exercise with its practice history and takes it out of today's set.
// Diary notes about it are kept, no longer linked to it. Returns how many sessions went.
export function deleteItem(id: Id): { sessions: number } {
  const s = store.state;
  const sessions = s.log.filter((e) => e.itemId === id).length;
  s.items = s.items.filter((x) => x.id !== id);
  s.log = s.log.filter((e) => e.itemId !== id);
  s.tracks = s.tracks.filter((t) => t.itemId !== id); // (their sound is kept a while, for Undo)
  if (s.plan) {
    // Its warm-ups go too, unless played (they stay, as plain exercises, so their entries still
    // belong to them).
    s.plan.items = s.plan.items.filter((i) => i.itemId !== id && (i.warmup !== id || planEntry(i)));
    for (const i of s.plan.items) if (i.warmup === id) delete i.warmup;
    s.plan.skipped = (s.plan.skipped || []).filter((x) => x !== id);
    s.plan.focusSkipped = (s.plan.focusSkipped || []).filter((x) => x !== id);
  }
  for (const e of s.diary) if (e.itemId === id) e.itemId = null;
  for (const w of s.wraps) delete w.next[id];
  return { sessions };
}

export function unmarkPlayed(itemId: Id, planItem: Partial<PlanItem> | null = null): void {
  const e = entryFor(itemId, planItem);
  if (e) store.state.log = store.state.log.filter((x) => x !== e);
}

// ---------- Familiarity ----------

// Ratings logged before a level change no longer count toward level suggestions.
export function setLevel(t: Item, level: Level): void {
  if (t.level === level) return;
  t.level = level;
  t.levelSetAt = Date.now();
}

// Newest-first entries, one per day (the latest): an exercise played as warm-ups before several
// tunes is still one day's session for suggestions.
export function latestPerDay(entries: LogEntry[]): LogEntry[] {
  const seen = new Set<string>();
  return entries.filter((e) => !seen.has(e.date) && seen.add(e.date));
}

// Familiar, by itself: something they didn't know, once it's been played on a few days (before today:
// until then, one can be unticked). Counted from the log, since its level was last set. True if any were.
export function settleLevels(): boolean {
  let any = false;
  const today = dateStr();
  const days = new Map<Id, Map<DateStr, number>>();
  for (const e of [...store.state.log].sort((a, b) => (a.at || 0) - (b.at || 0))) {
    if (e.warmup || e.date >= today) continue;
    const d = days.get(e.itemId) ?? days.set(e.itemId, new Map()).get(e.itemId)!;
    if (!d.has(e.date)) d.set(e.date, e.at || 0);
  }
  for (const t of store.state.items) {
    if (t.level) continue;
    const at = [...(days.get(t.id)?.values() ?? [])].filter((x) => x > (t.levelSetAt || 0))[DAYS_TO_FAMILIAR - 1];
    if (at == null) continue;
    t.level = 1;
    t.levelSetAt = at; // (as of that day: what's been played since counts toward the next)
    any = true;
  }
  return any;
}

// Suggest moving up to proficient once it's been gone back to a couple of times and hasn't been rough
// lately (or after a run of solid days); or down after a run of rough ones. (Mastered is theirs to say.)
export function levelSuggestion(t: Item, ask = standings()) {
  const recent = latestPerDay(store.state.log
    .filter((e) => e.itemId === t.id && (e.at || 0) > (t.levelSetAt || 0))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0)));
  const streak = (rating: Rating, n: number) => recent.length >= n && recent.slice(0, n).every((e) => e.rating === rating);
  if (t.level === 1) {
    const solid = streak('solid', SOLID_TO_LEVEL_UP);
    const { times, since } = ask(t);
    const calm = recent.length >= CALM_DAYS && recent.slice(0, CALM_DAYS).every((e) => e.rating !== 'rough');
    // (Not in the same few days its level was last set, or it was last said to be not yet.)
    const newer = !t.levelSetAt || (!!since && since > dateStr(new Date(t.levelSetAt)));
    if (solid || (times >= TIMES_TO_PROFICIENT && calm && newer)) {
      return { to: 2, up: true, text: `${LEVELS[2].label} now? ${solid ? `Solid ${SOLID_TO_LEVEL_UP} days in a row` : `Back to it ${times === 3 ? 'twice' : `${times - 1} times`}, not rough lately`}` };
    }
  }
  if (t.level > 0 && streak('rough', ROUGH_TO_LEVEL_DOWN)) {
    const to = t.level - 1;
    return { to, up: false, text: `${ROUGH_TO_LEVEL_DOWN} rough sessions in a row — mark it ${LEVELS[to].label} for now?` };
  }
  return null;
}
