import { store } from './store.js';
import { acquireAudio, onAudioReset, type Audio } from './audio.js';
import { keepAwake } from './keepawake.js';

// A drone: a held note, with its fifth if wanted, to play long tones, scales and tuning against. It goes
// on over every screen until it's stopped. What it was set to is remembered on this device.

/** root: concert, 0–11; octave: the one its note is in (3: C3 to B3). */
export interface DroneSet { root: number; octave: number; fifth: boolean; headphones: boolean }
export const OCTAVES = [2, 3, 4] as const;

const KEY = 'woodshed.drone';
const FADE_S = 0.25;
const LEVEL = 0.16;
// A reed-like tone (each overtone's strength): the overtones are what a phone's speaker can play of a low
// note, and what the ear tunes to. Nothing wavers in it, so any beating is between it and the player.
const OVERTONES = [0, 1, 0.6, 0.42, 0.26, 0.16, 0.1, 0.06, 0.04];

function read(): DroneSet {
  let k: Partial<DroneSet> | null = null;
  try { k = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* (none) */ }
  return {
    root: Number.isInteger(k?.root) && k!.root! >= 0 && k!.root! < 12 ? k!.root! : 10,
    octave: OCTAVES.find((o) => o === k?.octave) ?? 3,
    fifth: k?.fifth !== false,
    headphones: k?.headphones === true,
  };
}
let set: DroneSet | null = null;
let audio: Audio | null = null;
let out: GainNode | null = null; // what's sounding
let releaseAwake: (() => void) | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const fn of listeners) fn(); };

export const midiOf = ({ root, octave }: Pick<DroneSet, 'root' | 'octave'>): number => 12 * (octave + 1) + root;

function silence() {
  if (!out || !audio) return;
  const old = out, now = audio.ctx.currentTime;
  out = null;
  old.gain.cancelScheduledValues(now);
  old.gain.setTargetAtTime(0, now, FADE_S / 4);
  setTimeout(() => old.disconnect(), FADE_S * 1000 * 2);
}
function sound() {
  silence();
  const { ctx } = audio!, s = drone.set, now = ctx.currentTime;
  const g = (out = audio!.output());
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(LEVEL, now + FADE_S);
  const wave = ctx.createPeriodicWave(new Float32Array(OVERTONES.length), Float32Array.from(OVERTONES));
  const hz = (store.state?.settings.a4 || 440) * 2 ** ((midiOf(s) - 69) / 12);
  // (The fifth is a pure one, 3 to 2, so it doesn't beat with the note.)
  for (const [ratio, level] of s.fifth ? [[1, 1], [1.5, 0.55]] : [[1, 1]]) {
    const osc = ctx.createOscillator(), v = ctx.createGain();
    osc.setPeriodicWave(wave);
    osc.frequency.value = hz * ratio;
    v.gain.value = level;
    osc.connect(v).connect(g);
    osc.start();
  }
}

export const drone = {
  get on(): boolean { return !!audio; },
  get set(): DroneSet { return (set ??= read()); },
  /** Whether the mic hears it too: it's playing out loud. */
  get heard(): boolean { return this.on && !this.set.headphones; },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** Changed at once if it's playing. */
  change(to: Partial<DroneSet>): void {
    const was = this.set;
    set = { ...was, ...to };
    try { localStorage.setItem(KEY, JSON.stringify(set)); } catch { /* (for now, then) */ }
    if (audio && (set.root !== was.root || set.octave !== was.octave || set.fifth !== was.fifth)) sound();
    emit();
  },
  /** Call from a tap. */
  start(): void {
    if (audio) return;
    audio = acquireAudio('playback'); // (heard with the silent switch on, like the metronome)
    releaseAwake = keepAwake();
    sound();
    emit();
  },
  stop(): void {
    if (!audio) return;
    silence();
    const held = audio;
    audio = null;
    setTimeout(() => held.release(), FADE_S * 1000 * 2); // (once it's faded)
    releaseAwake?.();
    releaseAwake = null;
    emit();
  },
};
onAudioReset(() => { if (audio) { out = null; sound(); } });
