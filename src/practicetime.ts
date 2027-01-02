import type { DateStr, PracticeSession as Session } from './types.js';
import { store, save, flush } from './store.js';
import { today, addDays } from './dates.js';
import { uid } from './util.js';
import { moveOn, stopItem } from './active.js';

// Practice time: sessions of { id, date (the practice day it started on), start, end (ms) }, in
// state.sessions; state.timing is the id of the one running, or null.
//
// While the timer runs, its end is moved up to now every half minute the app is open, and when
// the app is hidden. So if the app is closed or the phone sleeps, the session ends when the app
// was last seen. Coming back soon (say, after playing along in another app) carries on the same
// session, counting the time away; after longer, the timer has stopped at that point (marked
// `away`), and the time away can still be counted (countTimeAway) — or, once the timer's been
// started again, the time between (countGap).
//
// "Soon" is up to an hour: time out in a backing-track app is practice too.

export const HEARTBEAT_MS = 30 * 1000;
export const AWAY_MS = 60 * 60 * 1000; // away longer than this: the timer stops when last seen
const MAX_AWAY_MS = 4 * 3600 * 1000; // the time away can be counted up to this long after

const sessions = () => (store.state.sessions ||= []);
export const running = () => (store.state.timing && sessions().find((s) => s.id === store.state.timing)) || null;

export function startPractice(now = Date.now()) {
  const r = running();
  if (r) return r;
  const s = { id: uid(), date: today(new Date(now)), start: now, end: now };
  sessions().push(s);
  store.state.timing = s.id;
  save();
  return s;
}

// A session added by hand (time the timer missed), on a practice day.
export function addSession(date: DateStr, start: number, end: number): Session {
  const s: Session = { id: uid(), date, start, end };
  sessions().push(s);
  sessions().sort((a, b) => a.start - b.start); // (in order: see awayGap)
  return s;
}

export function endPractice(now = Date.now()) {
  const s = running();
  if (!s) return null;
  s.end = Math.max(s.end, now);
  store.state.timing = null;
  stopItem(now);
  save();
  return s;
}

// Called every HEARTBEAT_MS while the app is open, when it's hidden and when it comes back.
// Returns 'stopped' if the timer stopped because the app was away too long (or the practice day
// ended). Moving the end up isn't an edit, so it doesn't save(): an Undo on offer stays usable.
export function heartbeat(now = Date.now()) {
  const s = running();
  if (!s) return null;
  if (now - s.end > AWAY_MS || today(new Date(now)) !== s.date) {
    s.away = true;
    store.state.timing = null;
    stopItem(null); // (when last seen)
    save();
    return 'stopped';
  }
  s.end = Math.max(s.end, now);
  moveOn(now);
  flush();
  return null;
}

// Today's last session, if the timer stopped while the app was away and that can still be undone.
export function awayStop(now = Date.now()) {
  if (running()) return null;
  const s = sessions().at(-1);
  return s?.away && s.date === today(new Date(now)) && now - s.end < MAX_AWAY_MS ? s : null;
}

// Count the time the app was away as practice too: the stopped session carries on until now.
export function countTimeAway(now = Date.now()) {
  const s = awayStop(now);
  if (!s) return null;
  delete s.away;
  s.end = now;
  store.state.timing = s.id;
  save();
  return s;
}

// Started again after the timer stopped while away (Start tapped, not Count since then): the time
// between the stopped session and today's next one, which can still be counted. Null if none.
export function awayGap(now = Date.now()): { ms: number; before: Session; after: Session } | null {
  const day = sessions().filter((s) => s.date === today(new Date(now)));
  const after = day.at(-1), before = day.at(-2);
  if (!after || !before?.away || after.start < before.end || after.start - before.end > MAX_AWAY_MS) return null;
  return { ms: after.start - before.end, before, after };
}
// Count it: the two become one session, from the first's start.
export function countGap(now = Date.now()) {
  const gap = awayGap(now);
  if (!gap) return null;
  gap.after.start = gap.before.start;
  store.state.sessions = sessions().filter((s) => s !== gap.before);
  save();
  return gap.after;
}

// Milliseconds practiced on a practice day (the running session up to now).
export function practicedMs(date = today(), now = Date.now()) {
  let ms = 0;
  for (const s of sessions()) {
    if (s.date !== date) continue;
    ms += (s.id === store.state.timing ? Math.max(s.end, now) : s.end) - s.start;
  }
  return ms;
}

// Milliseconds practiced per day: Map date → ms.
export function practicedByDay(now = Date.now()): Map<DateStr, number> {
  const m = new Map<DateStr, number>();
  for (const s of sessions()) {
    const end = s.id === store.state.timing ? Math.max(s.end, now) : s.end;
    m.set(s.date, (m.get(s.date) || 0) + end - s.start);
  }
  return m;
}

// ---------- Practice days ----------
// A day counts (for the streak, days practiced, the heatmap) if something was marked played, the
// timer ran a few minutes, or there was a lesson (a diary note marked as one). Its time is the
// timer's plus the lesson's.

const COUNTS_MS = 5 * 60 * 1000;
// Lessons' time per day (0 for one with no time given).
export function lessonsByDay(): Map<DateStr, number> {
  const m = new Map<DateStr, number>();
  for (const e of store.state.diary) if (e.lesson) m.set(e.date, (m.get(e.date) || 0) + (e.lessonMs || 0));
  return m;
}
export function timeByDay(now = Date.now()): Map<DateStr, number> {
  const m = practicedByDay(now);
  for (const [d, ms] of lessonsByDay()) m.set(d, (m.get(d) || 0) + ms);
  return m;
}
export function practiceDays(now = Date.now()): Set<DateStr> {
  const days = new Set<DateStr>(store.state.log.map((e) => e.date));
  for (const d of lessonsByDay().keys()) days.add(d);
  for (const [d, ms] of practicedByDay(now)) if (ms >= COUNTS_MS) days.add(d);
  return days;
}
// Days in a row, up to today (or, if today hasn't counted yet, yesterday).
export function streak(now = Date.now()): number {
  const days = practiceDays(now);
  let d = today(new Date(now));
  if (!days.has(d)) d = addDays(d, -1);
  let n = 0;
  for (; days.has(d); d = addDays(d, -1)) n++;
  return n;
}

// "45 min", "1 h 5 min"; under a minute: "<1 min".
export function fmtDuration(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 1) return '<1 min';
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

// A running clock: "4:05", "1:02:09".
export function fmtClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

// Whether the timer has run at all today (even for no time).
export const timedToday = (now = Date.now()) => !!running() || sessions().some((s) => s.date === today(new Date(now)));

// Marking something played starts the timer, if it hasn't been started (or stopped) today.
export function autoStart(now = Date.now()) {
  if (running() || sessions().some((s) => s.date === today(new Date(now)))) return null;
  return startPractice(now);
}
