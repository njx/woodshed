import { store } from './store.js';
import { openMic } from './media.js';
import { dbOf, detectPitch, noteOf, PitchTrace, NoteTimer, type EndedNote } from './pitch.js';
import { acquireAudio, onAudioReset, matchSampleRate, type Audio } from './audio.js';
import { keepAwake } from './keepawake.js';
import { drone } from './drone.js';

/** tracking: saving long tones (off each time it starts). */
export interface TunerState { running: boolean; error: boolean; mini: boolean; tracking: boolean }
/** A reading: the nearest note (concert MIDI), how far off (cents), the frequency, and when (performance.now()). */
export interface TunerReading { midi: number; cents: number; hz: number; at: number }
export type { TracePoint, NoteLength, EndedNote } from './pitch.js';

// The tuner's listening, apart from how it's shown: the full tuner (ui/tuner.js) and the mini one
// that stays on screen while you go through today's set both read from here. It listens until
// stopped; the screen stays on meanwhile.

export const TRACE_SECONDS = 10;
const DETECT_MS = 30;
export const LONG_TONE_MS = 2000; // with tracking on, a note held this long is saved

const listeners = new Set<(s: TunerState) => void>();
const st: TunerState = { running: false, error: false, mini: false, tracking: false };
const toneListeners = new Set<(tone: EndedNote) => void>();
let audio: Audio | null = null; // the shared audio, while listening (see audio.ts)
let stream: MediaStream | null = null;
let source: MediaStreamAudioSourceNode | null = null;
let analyser: AnalyserNode | null = null;
let buf: Float32Array<ArrayBuffer> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let releaseAwake: (() => void) | null = null;
let gen = 0; // each start; a mic request that answers after a stop (or a restart) is let go
let last: TunerReading | null = null; // { midi, cents, hz, at } (at: performance.now())
const trace = new PitchTrace(TRACE_SECONDS); // (its clock runs only while a note sounds)
// How long the note sounding (or the last one) lasted; with tracking on, long ones are passed on to save
// (not while the mic can hear the drone: it would be the drone's).
const lengths = new NoteTimer((n) => { if (st.tracking && !drone.heard && n.ms >= LONG_TONE_MS) for (const fn of toneListeners) fn(n); });

export const tuner = {
  get state(): TunerState { return { ...st }; },
  // The latest reading (or null), the last few seconds of them, and how long the note's lasted.
  get last(): TunerReading | null { return last; },
  trace,
  lengths,
  subscribe(fn: (s: TunerState) => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  // Call from a tap, so the phone lets the audio start.
  async start(): Promise<void> {
    if (st.running) return;
    st.running = true;
    st.error = false;
    emit();
    const mine = ++gen;
    try {
      // The shared audio, in a session that allows the mic alongside playback (the metronome
      // keeps clicking).
      audio = acquireAudio('record');
      releaseAwake = keepAwake();
      // The phone's own mic (or the recorder's), not earbuds': theirs would take them off playing.
      const s = await openMic();
      if (mine !== gen || !st.running) return s.getTracks().forEach((tr) => tr.stop()); // stopped meanwhile
      stream = s;
      // The recorder taking the mic (or the phone) can end this one: listen again.
      for (const tr of s.getAudioTracks()) tr.addEventListener('ended', () => { if (stream === s) setTimeout(revive, 300); });
      matchSampleRate(s.getAudioTracks()[0]?.getSettings?.().sampleRate);
      listen(audio.ctx);
      timer = setInterval(detect, DETECT_MS);
    } catch (err) {
      if (mine !== gen) return;
      console.warn('Tuner could not use the mic', err);
      teardown();
      st.running = false;
      st.error = true;
      emit();
    }
  },
  stop() {
    if (!st.running && !st.mini) return;
    gen++;
    teardown();
    st.running = false;
    st.mini = false;
    st.tracking = false;
    emit();
  },
  // Saving long tones (see onLongTone), or not.
  setTracking(on: boolean) {
    if (st.tracking === on) return;
    st.tracking = on;
    emit();
  },
  // Each long tone, as it ends, while tracking.
  onLongTone(fn: (tone: EndedNote) => void) {
    toneListeners.add(fn);
    return () => toneListeners.delete(fn);
  },
  // Shown small on every screen (true), or only in its sheet.
  setMini(mini: boolean) {
    if (st.mini === mini) return;
    st.mini = mini;
    emit();
  },
};

// Another part of the app needs the mic (the recorder, the mic test): the tuner lets it go, and
// the function returned has it listen again (as it was: small or not, tracking or not), if it was
// listening.
export function pauseTuner(): () => void {
  if (!st.running) return () => {};
  const { mini, tracking } = st;
  tuner.stop();
  return () => {
    if (st.running) return;
    tuner.setMini(mini);
    tuner.setTracking(tracking);
    tuner.start();
  };
}

// Back from the background (or after the recorder took the mic): phones can end the mic track,
// which would leave the mini tuner showing nothing: listen again from the start. (The audio itself
// is woken by audio.ts.)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && stream?.getAudioTracks().some((tr) => tr.readyState === 'ended' || tr.muted)) revive();
});
function revive() {
  if (!st.running || !stream || document.visibilityState !== 'visible') return;
  const { mini, tracking } = st;
  tuner.stop();
  tuner.setMini(mini); // keeps the pill (or sheet) as it was
  tuner.setTracking(tracking);
  tuner.start();
}

// The mic into an analyser, on the shared context (again, if that's been started afresh).
function listen(c: AudioContext) {
  source?.disconnect();
  analyser = c.createAnalyser();
  analyser.fftSize = 2048;
  buf = new Float32Array(analyser.fftSize);
  source = c.createMediaStreamSource(stream!); // (listening: it has the mic)
  source.connect(analyser);
}
onAudioReset((c) => { if (stream && analyser) listen(c); });

function emit() {
  for (const fn of listeners) fn(tuner.state);
}

function teardown() {
  clearInterval(timer ?? undefined);
  timer = null;
  stream?.getTracks().forEach((tr) => tr.stop());
  stream = null;
  source?.disconnect();
  source = null;
  analyser = null;
  audio?.release();
  audio = null;
  releaseAwake?.();
  releaseAwake = null;
  last = null;
  trace.clear();
  lengths.end(); // (a long tone that was still sounding is saved)
  lengths.clear();
}

function detect() {
  if (!analyser) return;
  const now = performance.now();
  // (buf!, audio!: start sets them before analyser, and teardown clears analyser with audio)
  analyser.getFloatTimeDomainData(buf!);
  const p = detectPitch(buf!, audio!.ctx.sampleRate);
  if (p && p.clarity > 0.8) {
    const n = noteOf(p.hz, store.state.settings.a4 || 440);
    // Smooth out jitter: average with the previous reading of the same note.
    const cents = last && last.midi === n.midi && now - last.at < 200 ? last.cents * 0.6 + n.cents * 0.4 : n.cents;
    last = { midi: n.midi, cents, hz: p.hz, at: now };
    trace.add(now, { midi: n.midi, cents });
    lengths.add(now, { ...n, db: dbOf(Math.sqrt(buf!.reduce((a, x) => a + x * x, 0) / buf!.length)) });
  } else {
    trace.add(now, null);
    lengths.add(now, null);
  }
}
