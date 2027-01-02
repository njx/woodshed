import { holdAudio } from './audiosession.js';

// The app's one AudioContext, shared by everything that plays or listens: the metronome and its
// walking bass, notation playing, the tuner, and the recorder's level meter. One clock for all of
// them, and one context (iOS allows only a few, and each new one starts silent until it's woken
// from a tap).
//
// Each user acquires it (the first time, from a tap, so the phone lets it start) and releases it
// when done. While anything holds it, it's kept running: woken when the phone suspends or
// interrupts it (a call, Siri, the mic starting) and when the app comes back to the front. With
// nothing holding it, it's suspended (to save the battery), not closed.
//
// Except in the background: another app that takes the sound then (a voice chat, say) is left to have it. And a context
// that's been through that can go on as if it were playing, with nothing heard, so the next thing started from a tap
// gets a new one (on an iPhone, after any time in the background: it can happen without a word).
//
// A user's sound goes through its own output (a GainNode to the speakers), so stopping it can
// silence what it had already scheduled, without touching anyone else's.

export interface Audio {
  ctx: AudioContext;
  /** A new output to the speakers, for this user's sound: disconnect it to stop it all. */
  output(): GainNode;
  release(): void;
}

let ctx: AudioContext | null = null;
let holders = 0;
let ran = false; // this one has run: it can again without a tap
let worn = false; // it may play nothing from here on
let lost = false; // it was stopped while the app was in the background, this last time
const hidden = () => globalThis.document?.visibilityState === 'hidden';
// (A new one can only start from a tap.)
const inTap = () => globalThis.navigator?.userActivation?.isActive !== false;
const resets = new Set<(ctx: AudioContext) => void>();

function make(): AudioContext {
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctx) throw new Error('no audio');
  const c = new Ctx();
  ran = worn = false;
  c.onstatechange = () => {
    if (c === ctx && c.state === 'running') ran = true;
    if (c !== ctx || !holders || c.state === 'running' || (c.state as string) === 'closed') return;
    worn = true;
    if (hidden()) lost = true;
    else c.resume().catch(() => {});
  };
  return c;
}

// Back in front: whatever was playing or listening goes on.
globalThis.document?.addEventListener('visibilitychange', () => {
  if (hidden()) { lost = false; if (ctx && globalThis.navigator?.audioSession) worn = true; }
  if (document.visibilityState === 'visible' && holders && ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
});

/**
 * Hold the shared context (made the first time: call from a tap). session: the iPhone's audio
 * session to hold with it (see audiosession.ts) — 'playback' to sound with the silent switch on,
 * 'record' to use the mic alongside playback.
 */
export function acquireAudio(session?: 'playback' | 'record'): Audio {
  renewAudio();
  ctx ||= make();
  holders++;
  const releaseSession = session ? holdAudio(session) : null;
  ctx.resume().catch(() => {});
  let done = false;
  return {
    get ctx() { return ctx!; }, // (the current one: see matchSampleRate)
    output() {
      const out = ctx!.createGain();
      out.connect(ctx!.destination);
      return out;
    },
    release() {
      if (done) return;
      done = true;
      releaseSession?.();
      if (--holders === 0) ctx?.suspend().catch(() => {});
    },
  };
}

/**
 * A new context, if the one there is may be silent for good, in a tap that starts something. For a user that has held
 * it since before (acquireAudio does this itself): true if it did, and everything on the old one was told (onAudioReset).
 */
export function renewAudio(): boolean {
  if (!ctx || !worn || !inTap()) return false;
  if (holders) replace();
  else { ctx.close().catch(() => {}); ctx = null; }
  return true;
}
/** Another app took the sound while this one was in the background. */
export const audioLost = (): boolean => lost;
/** Whether sound can start later on, without a tap. */
export const audioRan = (): boolean => !!ctx && ran && !worn;
/** For the mic's log. */
export const audioState = (): string => (ctx ? `${ctx.state}${holders ? ', in use' : ''}` : 'none');
/** Lets go of the context, if nothing's using it: the next to need one gets a new one. */
export function dropAudio(): void {
  if (!ctx || holders) return;
  ctx.close().catch(() => {});
  ctx = null;
}

/** The shared context's clock, if there is one (for showing what's playing). */
export const audioTime = (): number | null => ctx?.currentTime ?? null;

/**
 * A new context replaced the old one (see matchSampleRate): whatever was built on the old one
 * (outputs, scheduled sound, the mic's input) is gone, and is built again on this one.
 * Returns a function to stop listening.
 */
export function onAudioReset(fn: (ctx: AudioContext) => void): () => void {
  resets.add(fn);
  return () => resets.delete(fn);
}

/**
 * The mic runs at this sample rate (earbuds can switch to another when their mic comes on), and a
 * context left at the old one hears silence: a new one at the device's rate replaces it, and its
 * users build their part again (onAudioReset).
 */
export function matchSampleRate(rate: number | undefined): void {
  if (ctx && rate && ctx.sampleRate !== rate) replace();
}
function replace(): void {
  const old = ctx!;
  ctx = make();
  ctx.resume().catch(() => {});
  old.close().catch(() => {});
  for (const fn of [...resets]) fn(ctx);
}
