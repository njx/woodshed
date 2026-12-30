import { store, save } from './store.js';
import { invalidateUndo } from './commands/core.js';
import { BUCKET_ORDER, PRIORITY_WEIGHTS, SHIFTS } from './constants.js';
import { dateStr } from './dates.js';
import { isMinor } from './keys.js';
import { weightedPick, randomOf, uid, alphabetical } from './util.js';
import { itemStats, settleLevels, itemById, isPlayedToday, isPlanItemPlayed, planEntry } from './practice.js';
import { standings, focusPlaces, type Standing } from './nextup.js';
import { chooseExerciseKeys, keyFamiliarity } from './keystats.js';
import { chooseTypes } from './theory.js';
import { nextWarmups, altWarmup, warmupOf, fitsTune } from './warmups.js';
import { chartFor } from './charts.js';
import type { Bucket, Exercise, Id, Item, ItemStats, Key, LogEntry, Plan, PlanItem, Tune } from './types.js';

type Stats = Map<Id, ItemStats>;

// Which group of the day's set it's in (Always and Focus come before these).
type Asked = ReturnType<typeof standings>;
export function bucketOf(t: Item, ask: Asked = standings({ beforeToday: true })): Bucket {
  if (t.type === 'exercise') return 'exercise';
  const s = ask(t);
  return s.again ? 'again' : isNew(t, s) ? 'fresh' : 'back';
}
const isNew = (t: Item, s: Standing) => s.fresh && !t.level;

export function wantsNewKey(t: Tune): boolean {
  const mode = store.state.settings.newKeys;
  if (mode === 'never') return false;
  return mode === 'proficient' ? t.level >= 2 : t.level === 3;
}

// The candidates practiced least often (ties keep their order).
export function leastPracticed(candidates: Key[], played: Key[]): Key[] {
  let best: Key[] = [], min = Infinity;
  for (const k of candidates) {
    const n = played.filter((p) => p === k).length;
    if (n < min) { min = n; best = [k]; } else if (n === min) best.push(k);
  }
  return best;
}

// Which key to suggest: one of the usual keys, least practiced first; or for tunes you know
// well, a key outside the usual ones (same major/minor quality), least practiced first.
export function chooseKey(t: Tune, stats: Stats): Pick<PlanItem, 'key' | 'alt' | 'shift'> {
  const played = stats.get(t.id)?.keys || [];
  if (wantsNewKey(t)) {
    if (!t.keys.length) return { key: null, alt: true, shift: randomOf(Object.keys(SHIFTS).map(Number)) };
    const minor = isMinor(t.keys[0]);
    const others = [...Array(12).keys()].map((r) => r + (minor ? 12 : 0)).filter((k) => !t.keys.includes(k));
    if (!others.length) return { key: leastPracticed(t.keys, played)[0], alt: false, shift: null }; // already in every key
    return { key: randomOf(leastPracticed(others, played)), alt: true, shift: null };
  }
  if (!t.keys.length) return { key: null, alt: false, shift: null };
  return { key: leastPracticed(t.keys, played)[0], alt: false, shift: null };
}

// An exercise that only goes over a tune's chords (one that takes them from the tune, or is marked
// so): it comes up as a warm-up or through a tune, never in a key on its own.
export const onlyWithTunes = (t: Item): boolean => t.type === 'exercise' && (!!t.fromTune || !!t.tunesOnly);

// One picked for the day's set now and then: not Focus or Always (which get in their own way), nor Off.
const pickable = (t: Item): boolean => itemStatus(t) === 'on' && !onlyWithTunes(t);

// ---------- Today's tunes and exercises (Settings → Daily mix: so many of each) ----------
// First, all of what's to be played again (see nextup.ts), even if that's more than the number set:
// a few days on something is the point. Focus ones take up to all but one of the places. Any places
// left go to what's ready to come back after its week or its rest, or known and not played for a good
// while; or, now and then, to something new. There's luck in it, leaning to higher priority, what's
// been away longest for it, and (exercises) kinds not in the set yet. Always exercises are on top.
type Kind = Item['type'];
const NEW_SHARE = { fewer: 0.12, some: 0.25, more: 0.5 }; // of the free places, when there's a choice
const READY = 0.8; // of its time away: near enough
const isAwake = (s: Standing) => !(s.said && s.next !== 'again' && s.ready < 1); // (a focus one you've rested)

function priorityWeight(t: Item): number {
  const pw = (PRIORITY_WEIGHTS as Partial<Record<string, number[]>>)[store.state.settings.priority] || PRIORITY_WEIGHTS.some;
  return pw[(t.priority || 3) - 1];
}
const pickPool = (kind: Kind, exclude: Set<Id>) => store.state.items.filter((t) => t.type === kind && pickable(t) && !exclude.has(t.id) && !isPlayedToday(t.id));
const inSetOf = (plan: Plan, kind: Kind) => plan.items.filter((i) => {
  const t = itemById(i.itemId);
  return !i.warmup && t?.type === kind && !isAlways(t);
});

// One more tune or exercise for today's set (plan), not one of `exclude`; null if there are none.
export function pickNext(plan: Plan, kind: Kind, exclude: Set<Id>, ask: Asked = standings({ beforeToday: true })): Item | null {
  const kinds = inSetOf(plan, kind).map((i) => itemById(i.itemId)!).map((t) => (t.type === 'exercise' ? t.category : ''));
  const pool = pickPool(kind, exclude).map((t) => {
    const s = ask(t), ready = s.again ? Math.max(1, s.ready) : s.ready;
    const mix = t.type === 'exercise' ? 0.3 ** kinds.filter((k) => k === t.category).length : 1;
    return { t, s, ready, w: priorityWeight(t) * mix };
  });
  const fresh = pool.filter((x) => isNew(x.t, x.s));
  const back = pool.filter((x) => !isNew(x.t, x.s) && x.ready >= READY);
  // (Leaning to whichever has the higher priority: a critical new one gets in sooner.)
  const top = (xs: typeof pool) => Math.max(0, ...xs.map((x) => priorityWeight(x.t)));
  const share = NEW_SHARE[store.state.settings.newTunes || 'some'], n = share * top(fresh), b = (1 - share) * top(back);
  const wantNew = Math.random() * (n + b) < n;
  const from = (wantNew && fresh.length) || !back.length ? fresh : back;
  if (from.length) return weightedPick(from, (x) => x.w * (from === back ? Math.min(x.ready, 4) : 1))?.t ?? null;
  // Nothing else: what's nearest to coming back.
  return weightedPick(pool, (x) => x.w * Math.max(x.ready, 0.01) ** 2)?.t ?? null;
}
// What was to be played again, into today's set (all of it).
function addAgain(plan: Plan, exclude: Set<Id>, ask: Asked, stats: Stats): void {
  for (const t of store.state.items) {
    if (exclude.has(t.id) || onlyWithTunes(t) || !['on', 'focus'].includes(itemStatus(t)) || !ask(t).again) continue;
    if (!(t.type === 'tune' ? store.state.settings.tunes : store.state.settings.exercises)) continue; // (none of these a day)
    plan.items.push(makePlanItem(t, stats, t.focus ? 'focus' : bucketOf(t, ask)));
    exclude.add(t.id);
  }
}
// Today's set up to the number of tunes or exercises (after those and the focus ones; more of the
// focus ones if there's nothing else). A focus one skipped today keeps its place.
function fill(plan: Plan, kind: Kind, exclude: Set<Id>, stats: Stats, ask: Asked = standings({ beforeToday: true })): void {
  const s = store.state.settings, want = (kind === 'tune' ? s.tunes : s.exercises) ?? 0;
  const skipped = (plan.focusSkipped || []).filter((id) => itemById(id)?.type === kind && itemById(id)!.focus).length;
  for (let n = inSetOf(plan, kind).length + skipped; n < want; n++) {
    const t = pickNext(plan, kind, exclude, ask);
    if (!t) return addFocus(plan, kind, want - n, stats, ask);
    exclude.add(t.id);
    plan.items.push(makePlanItem(t, stats, bucketOf(t, ask)));
  }
}

export function makePlanItem(t: Item, stats: Stats, bucket: Bucket = bucketOf(t)): PlanItem {
  if (t.type === 'exercise') {
    const s = stats.get(t.id);
    const keys = chooseExerciseKeys(t, { played: s?.keys || [], lastPlayed: s?.keyLast || {}, familiarity: keyFamiliarity() });
    // Exercises that vary get a scale or chord type for each key (or one, if there are no keys).
    const types = t.vary ? chooseTypes(t.vary, Math.max(1, keys.length), s?.types || [], Math.random, typeCounts()) : null;
    return { pid: uid(), itemId: t.id, bucket, key: null, keys, ...(types ? { types } : {}), alt: false, shift: null };
  }
  return { pid: uid(), itemId: t.id, bucket, ...chooseKey(t, stats) };
}

// How often each scale or chord type has been played, across all exercises.
export function typeCounts(log: LogEntry[] = store.state.log): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const e of log) for (const id of e.types || []) counts[id] = (counts[id] || 0) + 1;
  return counts;
}

// ---------- How exercises relate to each other on a day (Settings → Exercises) ----------
//   own:   each exercise picks its own keys (and types);
//   day:   one or two keys of the day for all exercises that choose by weak keys or at random;
// (Warm-ups for tunes are added by hand: addWarmups.)
//
// Below, store.state.plan! where the code has just made sure of today's set (ensurePlan), or is only
// called once there is one.

export function applyExerciseFocus(plan: Plan = store.state.plan!): void {
  const mode = store.state.settings.exerciseFocus || 'own';
  if (mode === 'day') {
    if (!plan.dayKeys?.length) plan.dayKeys = chooseExerciseKeys({ keyMode: 'weak', keysPerSession: 2 }, { familiarity: keyFamiliarity() });
    for (const it of plan.items) {
      const t = itemById(it.itemId);
      if (t?.type === 'exercise' && !it.warmup && !isPlayedToday(t.id)) useDayKeys(t, it, plan);
    }
  }
  plan.mode = mode;
  orderPlan(plan);
}

// An exercise that picks keys by weak keys or at random takes the keys of the day (and types to go
// with them), when there are some.
function useDayKeys(t: Exercise, it: PlanItem, plan: Plan): void {
  if (!plan.dayKeys?.length || !['weak', 'random'].includes(t.keyMode || 'weak')) return;
  it.keys = plan.dayKeys.slice(0, Math.max(1, Math.min(t.keysPerSession || 1, plan.dayKeys.length)));
  if (t.vary) it.types = chooseTypes(t.vary, it.keys.length, itemStats().get(t.id)?.types || [], Math.random, typeCounts());
}

// Puts a tune or exercise into today's set (from its details). False if it's already there.
export function addToToday(t: Item): boolean {
  ensurePlan();
  const plan = store.state.plan!;
  if (inToday(t)) return false;
  plan.items.push(makePlanItem(t, itemStats(), isAlways(t) ? 'always' : t.focus ? 'focus' : bucketOf(t)));
  plan.skipped = (plan.skipped || []).filter((id) => id !== t.id);
  plan.focusSkipped = (plan.focusSkipped || []).filter((id) => id !== t.id); // (a focus or always one taken out earlier)
  orderPlan(plan);
  save();
  return true;
}
// Whether it's in today's set in its own right (not only as a warm-up).
export const inToday = (t: Item): boolean => !!todayItem(t);

// ---------- Changing today's instance of an item ----------
// What varies from day to day (an exercise's keys and types, a tune's key) can be changed for
// today; if it's been played already, the logged session changes with it. Not for warm-ups,
// whose keys and chords come from their tune.

// The item's own place in today's set (not a warm-up), if any.
export function todayItem(t: Item): PlanItem | null {
  const plan = store.state.plan;
  return plan?.date === dateStr() ? plan.items.find((i) => i.itemId === t.id && !i.warmup) || null : null;
}

// An exercise's keys today (roots 0–11, in order), with a type for each if it varies them.
export function setTodayKeys(it: PlanItem, keys: Key[], types: string[] | null = null): void {
  it.keys = [...keys];
  if (types) it.types = [...types];
  else delete it.types;
  const e = planEntry(it);
  if (e) {
    if (keys.length) e.keys = [...keys];
    else delete e.keys;
    if (types?.length) e.types = [...types];
    else delete e.types;
  }
  save();
}

// A tune's key today (0–23). Its unplayed warm-ups are made again in the new key.
export function setTodayKey(it: PlanItem, key: Key | null): void {
  const t = itemById(it.itemId);
  it.key = key;
  it.alt = key != null && !!t?.keys?.length && !t.keys.includes(key);
  it.shift = null;
  const e = planEntry(it);
  if (e) { e.key = key; e.alt = it.alt; e.shift = null; }
  const plan = store.state.plan!;
  const redo = plan.items.filter((i) => i.warmup === it.itemId && !isPlanItemPlayed(i)).length;
  if (t?.type === 'tune' && redo) { // (only tunes have warm-ups)
    plan.items = plan.items.filter((i) => i.warmup !== it.itemId || isPlanItemPlayed(i));
    addWarmups(t, redo); // as many as it had, in the new key
  }
  save();
}

// Swaps the warm-up at index i of today's set for another (see altWarmup). False if there's none.
export function swapWarmup(i: number, plan: Plan = store.state.plan!): boolean {
  const it = plan.items[i];
  const t = it?.warmup && itemById(it.warmup);
  if (!t || t.type !== 'tune') return false; // (a warm-up is always for a tune)
  const tuneItem = plan.items.find((x) => x.itemId === it.warmup && !x.warmup);
  const have = plan.items.filter((x) => x !== it && x.warmup === it.warmup);
  const alt = altWarmup(t, it, { key: tuneItem?.key ?? null, have });
  if (!alt) return false;
  plan.items[i] = alt;
  return true;
}

// Another focus tune or exercise (same type as t) for today's set, at random: one not in it or
// taken out today. Null if there's none.
export function pickFocus(t: Item): Item | null {
  const plan = store.state.plan!;
  const pool = store.state.items.filter((x) => x.type === t.type && x.focus && x.id !== t.id
    && !(plan.focusSkipped || []).includes(x.id) && !plan.items.some((i) => i.itemId === x.id && !i.warmup));
  return pool.length ? randomOf(pool) : null;
}

// Unplayed warm-ups for tunes no longer in today's set go (in any setting).
export function dropOrphanWarmups(plan: Plan = store.state.plan!): void {
  const tunes = new Set(plan.items.filter((it) => !it.warmup).map((it) => it.itemId));
  plan.items = plan.items.filter((it) => !it.warmup || tunes.has(it.warmup) || isPlanItemPlayed(it));
}

/** The exercises with a place at the start of the set, in order. */
export const placed = (): Exercise[] => (store.state.items.filter((t) => t.type === 'exercise' && !!t.place) as Exercise[]).sort((a, b) => a.place! - b.place!);
/** Gives one a place (1: first; past the end is last; 0: none), moving the others along. */
export function setPlace(t: Exercise, place: number): void {
  const others = placed().filter((x) => x !== t);
  if (place > 0) others.splice(place - 1, 0, t);
  else delete t.place;
  others.forEach((x, i) => { x.place = i + 1; });
  if (store.state.plan) orderPlan();
}

// The order of today's set: exercises (ones with a place, in order, then always ones), then tunes, focus ones first; the rest mixed up (each tune
// has a random `mix` for the day, so the order holds) or by group (working on, coming back, new), as set.
// Each tune's warm-ups go just before it. Warm-ups for a tune that isn't in the set go with the
// exercises.
export function orderPlan(plan: Plan = store.state.plan!): void {
  const { tuneOrder } = store.state.settings;
  const isTune = (it: PlanItem) => itemById(it.itemId)?.type === 'tune';
  const ownTune = (it: PlanItem) => it.warmup && plan.items.some((x) => !x.warmup && x.itemId === it.warmup);
  for (const it of plan.items) if (typeof it.mix !== 'number') it.mix = Math.random();
  const mixed = (tuneOrder || 'mixed') === 'mixed';
  const rank = (it: PlanItem) => {
    const t = itemById(it.itemId);
    if (t?.type === 'exercise' && t.place) return t.place - 2000;
    if (!isTune(it)) return it.bucket === 'always' ? -3 : it.bucket === 'focus' ? -2 : -1; // exercises up top (always, then focus ones first)
    if (mixed && isTune(it) && it.bucket !== 'focus') return 2 + it.mix!; // after focus and exercises
    return BUCKET_ORDER[it.bucket] ?? 9;
  };
  const main = plan.items.filter((it) => !ownTune(it));
  main.sort((a, b) => rank(a) - rank(b));
  plan.items = main.flatMap((it) => [...plan.items.filter((w) => ownTune(w) && w.warmup === it.itemId), it]);
}

// After the exercise setting changes: picks today's exercises again (keeping played ones,
// focus ones, and the tunes), then applies the setting.
export function refreshExercises(): void {
  const plan = store.state.plan;
  if (!plan || plan.date !== dateStr()) return buildPlan(); // made with the current setting
  syncFocus();
  repickExercises(plan);
}

function repickExercises(plan: Plan) {
  const drop = (it: PlanItem) => it.bucket === 'exercise' && !it.warmup && !isPlanItemPlayed(it); // warm-ups you added stay
  plan.items = plan.items.filter((it) => !drop(it));
  delete plan.dayKeys;
  fill(plan, 'exercise', excludedIds(), itemStats());
  applyExerciseFocus(plan);
  save();
}

// Adds `n` warm-ups for a tune to today's set, just before it (and the tune, if it isn't there):
// the next ones nextWarmups suggests. Returns how many were added.
export function addWarmups(t: Tune, n = 1): number {
  ensurePlan();
  const plan = store.state.plan!;
  if (!todayItem(t)) addToToday(t);
  const key = todayItem(t)?.key ?? null;
  const have = plan.items.filter((i) => i.warmup === t.id);
  const warm = nextWarmups(t, { key, have, avoid: new Set(plan.items.map((i) => i.itemId)), n });
  if (!warm.length) return 0;
  plan.items.push(...warm);
  plan.skipped = (plan.skipped || []).filter((id) => !warm.some((w) => w.itemId === id));
  orderPlan(plan);
  save();
  return warm.length;
}

// Try exercise x through a tune: adds the next tune to try it with to today's set (if it isn't
// there), with x as a warm-up just before it. Suggested: one of today's tunes, else one whose chords
// it fits, else one you know; not one it's already before today. Returns the tune, or null.
// tune: the one to try it with (picked), or null to have one suggested.
export function tryWithTune(x: Exercise, tune: Tune | null = null): Tune | null {
  ensurePlan();
  const plan = store.state.plan!;
  const ask = standings({ beforeToday: true });
  const has = (t: Tune) => plan.items.some((i) => i.itemId === x.id && i.warmup === t.id);
  const tunes = store.state.items.filter((t): t is Tune => t.type === 'tune' && !t.off && !!chartFor(t) && !has(t));
  const today = tunes.filter((t) => todayItem(t) && !isPlanItemPlayed(todayItem(t)!));
  const fit = tunes.filter((t) => fitsTune(x, t));
  const known = tunes.filter((t) => t.level >= 1);
  const pool = fit.length ? fit : known.length ? known : tunes;
  const t = tune || today[0] || weightedPick(pool, (u) => priorityWeight(u) * Math.max(0.1, Math.min(4, ask(u).ready)));
  if (!t) return null;
  if (!todayItem(t)) addToToday(t);
  const item = warmupOf(t, x, { key: todayItem(t)?.key ?? null });
  if (!item) return null;
  plan.items.push(item);
  orderPlan(plan);
  save();
  return t;
}

// Tunes to try exercise x with, best first: today's, then ones whose chords it fits, then ones you
// know, then the rest (each by name); none it's already before today.
export function tunesToTry(x: Exercise) {
  const plan = store.state.plan;
  const has = (t: Tune) => plan?.items.some((i) => i.itemId === x.id && i.warmup === t.id);
  const tunes = store.state.items.filter((t): t is Tune => t.type === 'tune' && !t.off && !!chartFor(t) && !has(t)).sort(alphabetical);
  const today = tunes.filter((t) => todayItem(t));
  const fit = tunes.filter((t) => !todayItem(t) && fitsTune(x, t));
  const rest = tunes.filter((t) => !todayItem(t) && !fit.includes(t));
  return { today, fit, known: rest.filter((t) => t.level >= 1), other: rest.filter((t) => !(t.level >= 1)) };
}

// Puts warm-up `item` (from warmupChoices) before tune t in today's set (adding the tune if need be).
export function addWarmup(t: Tune, item: PlanItem): void {
  ensurePlan();
  const plan = store.state.plan!;
  if (!todayItem(t)) addToToday(t);
  plan.items.push({ ...item, pid: uid() });
  orderPlan(plan);
  save();
}

export function excludedIds(): Set<Id> {
  const plan = store.state.plan;
  const ex = new Set<Id>(plan?.skipped || []);
  for (const it of plan?.items || []) ex.add(it.itemId);
  return ex;
}

// keepPlayed: rebuild today's set but keep whatever has already been played.
export function buildPlan(keepPlayed = false): void {
  const state = store.state;
  const stats = itemStats();
  const today = dateStr();
  const prev = keepPlayed && state.plan?.date === today ? state.plan : null;
  const kept = prev ? prev.items.filter((it) => isPlanItemPlayed(it)) : [];
  const exclude = new Set(prev ? [...prev.skipped, ...prev.items.map((i) => i.itemId)] : []);
  const items = [...kept];
  state.plan = {
    date: today,
    withExercises: true,
    items,
    skipped: prev ? [...exclude].filter((id) => !items.some((i) => i.itemId === id)) : [],
    focusSkipped: prev?.focusSkipped || [],
    ...(prev?.dayKeys ? { dayKeys: prev.dayKeys } : {}),
  } as Plan; // (its mode is set by applyExerciseFocus, below)
  // What's to be played again (when it's picked again, still: only what you took out isn't), focus
  // ones whose turn it is, then the rest.
  const ask = standings({ beforeToday: true });
  addAgain(state.plan, new Set([...(prev?.skipped || []), ...(prev?.focusSkipped || []), ...items.map((i) => i.itemId)]), ask, stats);
  syncFocus();
  for (const i of state.plan.items) exclude.add(i.itemId);
  fill(state.plan, 'exercise', exclude, stats, ask);
  fill(state.plan, 'tune', exclude, stats, ask);
  state.plan.skipped = state.plan.skipped.filter((id) => !state.plan!.items.some((i) => i.itemId === id));
  applyExerciseFocus(state.plan);
  save();
}

// Focus on or off. Turned on, it's in today's set straight away (whatever the daily number).
export function setFocus(t: Item, on: boolean): void {
  t.focus = !!on;
  if (store.state.plan?.date !== dateStr()) return;
  if (t.focus) {
    store.state.plan!.focusSkipped = (store.state.plan!.focusSkipped || []).filter((x) => x !== t.id);
    addToToday(t);
  }
  syncFocus();
}

type ItemStatus = 'always' | 'focus' | 'on' | 'off';

// An exercise can be 'always': in every day's set, on top of the day's number of exercises.
export const isAlways = (t: Item): boolean => t.type === 'exercise' && !!t.always;
// A tune or exercise is 'focus' (kept in the set; many take turns), 'on' (can be picked) or 'off' (left out:
// not picked, nor offered as a warm-up), for practicing from a smaller pool for a while.
export const itemStatus = (t: Item): ItemStatus => (isAlways(t) ? 'always' : t.focus ? 'focus' : t.off ? 'off' : 'on');
export function setItemStatus(t: Item, status: ItemStatus): void {
  if (status === 'off') t.off = true;
  else delete t.off;
  if (t.type === 'exercise') {
    if (status === 'always') t.always = true;
    else delete t.always;
  }
  setFocus(t, status === 'focus');
  // (In today's set straight away, even if it was taken out earlier.)
  if (status === 'always' && store.state.plan?.date === dateStr()) addToToday(t);
}

// Focus items are in every day's set (among the day's number of each) unless skipped for today, and
// always ones too (on top of that number).
export function syncFocus(): void {
  const plan = store.state.plan!;
  plan.focusSkipped ||= [];
  const stats = itemStats();
  for (const it of plan.items) {
    const t = itemById(it.itemId);
    if (!t || it.warmup) continue;
    if (isAlways(t)) it.bucket = 'always';
    else if (t.focus) it.bucket = 'focus';
    else if (it.bucket === 'focus' || it.bucket === 'always') it.bucket = bucketOf(t);
  }
  for (const t of store.state.items) {
    if (!isAlways(t) || onlyWithTunes(t) || plan.focusSkipped.includes(t.id) || plan.items.some((i) => i.itemId === t.id && !i.warmup)) continue;
    plan.items.push(makePlanItem(t, stats, 'always'));
  }
  // Up to all but one of the day's places, taking turns.
  for (const type of ['tune', 'exercise'] as const) {
    // (Ones taken out for today count: their place isn't filled by another.)
    const inSet = plan.items.filter((i) => i.bucket === 'focus' && !i.warmup && itemById(i.itemId)?.type === type).length
      + plan.focusSkipped.filter((id) => itemById(id)?.type === type && itemById(id)!.focus).length;
    if (focusPlaces(type) > inSet) addFocus(plan, type, focusPlaces(type) - inSet, stats);
  }
  orderPlan(plan);
}
// n more focus items of a type, least recently played first (not one you've said to rest).
function addFocus(plan: Plan, type: Item['type'], n: number, stats: Stats, ask: Asked = standings({ beforeToday: true })): void {
  const next = store.state.items
    .filter((t) => t.type === type && t.focus && isAwake(ask(t)) && !onlyWithTunes(t) && !(plan.focusSkipped || []).includes(t.id) && !plan.items.some((i) => i.itemId === t.id && !i.warmup))
    .sort((a, b) => (stats.get(a.id)?.last || '').localeCompare(stats.get(b.id)?.last || ''));
  for (const t of next.slice(0, Math.max(0, n))) plan.items.push(makePlanItem(t, stats, 'focus'));
}

export function ensurePlan(): void {
  const plan = store.state.plan;
  if (!plan || plan.date !== dateStr()) {
    invalidateUndo(); // (a new day's set: an undo from before would put yesterday's back)
    settleLevels();
    return buildPlan();
  }
  // A set made before exercises existed (e.g. earlier today, before an update): add them once.
  if (!plan.withExercises) {
    fill(plan, 'exercise', excludedIds(), itemStats());
    plan.withExercises = true;
    save();
  }
  syncFocus();
  // Made with another exercise setting: picked again. One from before there were settings for this
  // (no mode) keeps the exercises already shown, and just gets what the setting adds.
  const mode = store.state.settings.exerciseFocus || 'own';
  if (plan.mode == null) { applyExerciseFocus(plan); save(); }
  else if (plan.mode !== mode) repickExercises(plan);
}

// Picks today's keys (and types) for an exercise again, after how it picks its keys changes (unless
// it's already been played today). With no key, there are none.
export function refreshKeys(t: Exercise): void {
  const item = todayItem(t);
  if (!item || isPlanItemPlayed(item)) return;
  const fresh = makePlanItem(t, itemStats(), item.bucket);
  item.keys = fresh.keys;
  if (fresh.types) item.types = fresh.types;
  else delete item.types;
  const plan = store.state.plan!; // (it's in today's set)
  if (plan.mode === 'day') useDayKeys(t, item, plan);
}

// Picks today's scale or chord types for an exercise again, after its settings change (unless
// it's already been played today). `types` asks for particular ones, in key order.
export function refreshTypes(t: Exercise, types: string[] | null = null): void {
  const item = todayItem(t);
  if (!item || isPlanItemPlayed(item)) return;
  if (!t.vary) { delete item.types; return; }
  const count = Math.max(1, item.keys?.length || 0);
  const wanted = (types || []).filter((id) => t.vary!.types.includes(id)).slice(0, count);
  const rest = chooseTypes(t.vary, count - wanted.length, itemStats().get(t.id)?.types || []);
  item.types = [...wanted, ...rest];
}
