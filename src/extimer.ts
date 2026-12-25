import { acquireAudio, onAudioReset, type Audio } from './audio.js';
import { keepAwake } from './keepawake.js';
import { dateStr } from './dates.js';
import type { DateStr, Exercise, Id } from './types.js';

// A timer for practicing an exercise, with an alarm when it's done. How long is the exercise's own
// (t.timer, in minutes), or as changed for today. One runs at a time.
//
// It goes by the clock, and it's kept on this device (not with the practice data), so it's still
// right after the app's been away or closed. The phone lets nothing ring from the background, so
// the screen's kept on while it runs; back in the app after it ended, it says so.

export const MIN_MINUTES = 1;
export const MAX_MINUTES = 180;
const RING_MS = 30000; // how long it rings if it isn't stopped (what it says stays)
const MINUTE = 60000;
const OLD_MS = 6 * 60 * MINUTE; // ended longer ago than this, it isn't mentioned as the app opens

export interface ExerciseTimer {
  itemId: Id;
  /** How long it was set for (ms), with any minutes added. */
  ms: number;
  /** When it ends, or ended; null while it's paused. */
  endAt: number | null;
  /** What was left (ms) when it was paused. */
  left: number;
  done: boolean;
}

const KEY = 'woodshed.timer';
let timer: ExerciseTimer | null = null;
let today: { date: DateStr; minutes: Record<Id, number> } | null = null; // changed for today
let tick: ReturnType<typeof setInterval> | undefined;
let releaseAwake: (() => void) | null = null;
let held: Audio | null = null; // while it runs (see holdSound)
let ringing: { audio: Audio; out: GainNode; end: ReturnType<typeof setTimeout> } | null = null;
const listeners = new Set<() => void>();

const isMs = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
function keep() {
  try { localStorage.setItem(KEY, JSON.stringify({ timer, today, usual: true })); } catch { /* (just not remembered) */ }
}
function emit() { for (const fn of listeners) fn(); }

// After any change: ticking and the screen kept on while it runs; remembered; shown.
function changed() {
  const on = !!timer && !timer.done && timer.endAt != null;
  clearInterval(tick);
  tick = on ? setInterval(check, 250) : undefined;
  if (on || ringing) releaseAwake ||= keepAwake();
  else { releaseAwake?.(); releaseAwake = null; }
  if (!on) { held?.release(); held = null; }
  keep();
  emit();
}

function check() {
  if (!timer || timer.done || timer.endAt == null) return;
  if (Date.now() < timer.endAt) return emit();
  timer.done = true;
  if (Date.now() - timer.endAt < RING_MS) ring(); // (not one that ended long ago, while the app was away)
  changed();
}

// The alarm: three quick high notes and a rest, over and over.
function ring() {
  silence();
  let audio: Audio;
  try { audio = acquireAudio('playback'); } catch { return; } // no audio: it still says it's done
  const { ctx } = audio, out = audio.output();
  for (let t = ctx.currentTime + 0.05, end = t + RING_MS / 1000; t < end; t += 1.5) {
    for (const [i, hz] of [1568, 1568, 2093].entries()) {
      const osc = ctx.createOscillator(), gain = ctx.createGain(), at = t + i * 0.18;
      osc.type = 'triangle';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.7, at + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.16);
      osc.connect(gain).connect(out);
      osc.start(at);
      osc.stop(at + 0.17);
    }
  }
  ringing = { audio, out, end: setTimeout(() => { silence(); changed(); }, RING_MS) };
}
function silence() {
  if (!ringing) return;
  clearTimeout(ringing.end);
  ringing.out.disconnect();
  ringing.audio.release();
  ringing = null;
}
// The phone lets sound start only from a tap: the tap that starts the timer starts the audio, kept
// running (silent) until it rings. (Not as 'playback', which would stop another app's music.)
function holdSound() {
  try { held ||= acquireAudio(); } catch { /* no audio: it still says when it's done */ }
}
onAudioReset(() => { if (ringing) ring(); });

export const exTimer = {
  get state(): Readonly<ExerciseTimer> | null { return timer; },
  get ringing(): boolean { return !!ringing; },
  /** Counting down or ringing: the app shouldn't reload (it would lose the sound). */
  get busy(): boolean { return !!tick || !!ringing; },
  /** What's left, in ms (0 once it's done). */
  left(now = Date.now()): number {
    if (!timer || timer.done) return 0;
    return timer.endAt == null ? timer.left : Math.max(0, timer.endAt - now);
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** How long it's set for (minutes): the exercise's own, or as changed for today; null if it has none. */
  minutes(t: Exercise): number | null {
    return t.timer ? (today?.date === dateStr() ? today.minutes[t.id] : null) ?? t.timer : null;
  },
  /** Changed for today only. */
  setMinutes(id: Id, minutes: number): void {
    if (today?.date !== dateStr()) today = { date: dateStr(), minutes: {} };
    today.minutes[id] = minutes;
    keep();
    emit();
  },
  /** Call from a tap (see holdSound). In place of one running for another exercise. */
  start(itemId: Id, minutes: number): void {
    silence();
    holdSound();
    const ms = minutes * MINUTE;
    timer = { itemId, ms, endAt: Date.now() + ms, left: ms, done: false };
    changed();
  },
  pause(): void {
    if (!timer || timer.done || timer.endAt == null) return;
    timer.left = this.left();
    timer.endAt = null;
    changed();
  },
  resume(): void {
    if (!timer || timer.done || timer.endAt != null) return;
    holdSound();
    timer.endAt = Date.now() + timer.left;
    changed();
  },
  /** More (or less) time on the one going; once it's done, on for that long again. */
  add(minutes: number): void {
    if (!timer) return;
    const left = this.left() + minutes * MINUTE;
    if (left <= 0) return;
    if (timer.done || timer.endAt != null) holdSound();
    silence();
    timer.ms += minutes * MINUTE;
    timer.left = left;
    if (timer.done || timer.endAt != null) timer.endAt = Date.now() + left;
    timer.done = false;
    changed();
  },
  /** Stopped (or its alarm is). */
  stop(): void {
    silence();
    timer = null;
    changed();
  },
  /**
   * Times set when one for an exercise without a usual time was only for that day (and so was lost the
   * next): given once, to be kept.
   */
  setForADay(): Record<Id, number> {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!s || s.usual || !s.today?.minutes || typeof s.today.minutes !== 'object') return {};
      return Object.fromEntries(Object.entries(s.today.minutes).filter((e): e is [Id, number] => Number.isInteger(e[1]) && (e[1] as number) >= MIN_MINUTES && (e[1] as number) <= MAX_MINUTES));
    } catch { return {}; }
  },
  /** As the app opens: the one that was going, if any. */
  restore(): void {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      const t = s?.timer;
      if (t && typeof t.itemId === 'string' && isMs(t.ms) && isMs(t.left) && (t.endAt === null || isMs(t.endAt))) {
        timer = { itemId: t.itemId, ms: t.ms, endAt: t.endAt, left: t.left, done: !!t.done };
        // (One that ended long ago is old news.)
        if (timer.endAt != null && Date.now() - timer.endAt > OLD_MS) timer = null;
        // (The app's just opened, so its audio needs a tap again.)
        document.addEventListener('click', () => { if (timer && !timer.done && timer.endAt != null) holdSound(); }, { once: true, capture: true });
      }
      if (s?.today?.date === dateStr() && s.today.minutes && typeof s.today.minutes === 'object') {
        today = { date: s.today.date, minutes: Object.fromEntries(Object.entries(s.today.minutes).filter((e): e is [Id, number] => isMs(e[1]))) };
      }
    } catch { /* none kept */ }
    changed();
    check();
  },
};

globalThis.document?.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
