import { store } from './store.js';
import { daysBetween, today } from './dates.js';
import { itemById } from './practice.js';
import { uid } from './util.js';
import type { DateStr, Id, Item, ItemTime, PlanItem } from './types.js';

// What's being practiced now: one thing in today's set at a time, from Start on its card until Stop (or the next
// one's Start, its ✓, or the end of practice). The tools at the top of Today are for it, and the time goes on it:
// state.times has each stretch, and state.active is the id of the one going, or null. Like the practice
// timer's sessions, its end is moved up as it goes (see practicetime.ts heartbeat).

const SLIP_MS = 5000; // shorter than this: started by mistake

export const active = (): ItemTime | null => {
  const a = store.state.active ? store.state.times.find((x) => x.id === store.state.active) : null;
  return a && itemById(a.itemId) ? a : null;
};
/** What's going, with its place in today's set. */
export function activeNow(): { t: Item; it: PlanItem } | null {
  const a = active(), it = a && store.state.plan?.items.find((i) => i.pid === a.pid);
  return it ? { t: itemById(a.itemId)!, it } : null;
}

export function startItem(it: PlanItem, now = Date.now()): void {
  stopItem(now);
  const a: ItemTime = { id: uid(), date: today(new Date(now)), itemId: it.itemId, pid: it.pid, start: now, end: now };
  store.state.times.push(a);
  store.state.active = a.id;
}
/** Stopped now; or, if the app was away too long, when it was last seen (now: null). */
export function stopItem(now: number | null = Date.now()): ItemTime | null {
  const a = store.state.times.find((x) => x.id === store.state.active) ?? null;
  store.state.active = null;
  if (!a) return null;
  if (now != null) a.end = Math.max(a.end, now);
  if (a.end - a.start < SLIP_MS) store.state.times = store.state.times.filter((x) => x !== a);
  return a;
}
/** Its end, moved up to now. */
export function moveOn(now: number): void {
  const a = active();
  if (a) a.end = Math.max(a.end, now);
}
/** Today's set has changed: what's going may not be in it any more. */
export function stopIfGone(): void {
  if (store.state.active && !activeNow()) stopItem();
}

const lengthOf = (x: ItemTime, now: number) => (x.id === store.state.active ? Math.max(x.end, now) : x.end) - x.start;
/** The time spent on something on a day (ms), up to now. */
export function timeOn(itemId: Id, date: DateStr = today(), now = Date.now()): number {
  return store.state.times.reduce((n, x) => n + (x.itemId === itemId && x.date === date ? lengthOf(x, now) : 0), 0);
}
/** The time on each thing, the most first: on a day, or over the last so many. */
export function timeOnEach(when: { date: DateStr } | { days: number }, now = Date.now()): { t: Item; ms: number }[] {
  const ms = new Map<Id, number>(), day = today(new Date(now));
  for (const x of store.state.times) {
    if ('date' in when ? x.date !== when.date : daysBetween(x.date, day) >= when.days) continue;
    ms.set(x.itemId, (ms.get(x.itemId) ?? 0) + lengthOf(x, now));
  }
  return [...ms].flatMap(([id, n]) => { const t = itemById(id); return t ? [{ t, ms: n }] : []; }).sort((a, b) => b.ms - a.ms);
}
/** Puts right how long was spent on something on a day (0: none). */
export function setTimeOn(itemId: Id, date: DateStr, ms: number): void {
  const its = store.state.times.filter((x) => x.itemId === itemId && x.date === date);
  store.state.times = store.state.times.filter((x) => !its.includes(x));
  if (its.length && ms > 0) store.state.times.push({ ...its[0], end: its[0].start + ms });
}
