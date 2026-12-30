import { MAJOR } from './keys.js';
import { TRANSPOSITIONS } from './constants.js';
import type { Transposition } from './types.js';

// Pitch detection for the tuner: the YIN algorithm (de Cheveigné & Kawahara, 2002) on a block of
// mic samples. Works well for single-line instruments like sax, including notes with strong
// overtones, where picking the loudest frequency would often land on a harmonic.

export const MIN_HZ = 50; // below a tenor's low B♭ (concert A♭2, 104 Hz) and a bari's (55 Hz)
export const MAX_HZ = 2000;

// Returns { hz, clarity 0–1 } or null when there's no clear note (silence, noise, chords).
export function detectPitch(buf: Float32Array, sampleRate: number, { minHz = MIN_HZ, maxHz = MAX_HZ, threshold = 0.15, minRms = 0.01 } = {}): { hz: number; clarity: number } | null {
  const n = buf.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += buf[i] * buf[i];
  if (Math.sqrt(sum / n) < minRms) return null;

  const maxTau = Math.min(Math.floor(sampleRate / minHz), Math.floor(n / 2));
  const minTau = Math.max(2, Math.floor(sampleRate / maxHz));
  const w = n - maxTau;
  // Difference function, then cumulative-mean-normalized (d'[0] = 1).
  const d = new Float32Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let s = 0;
    for (let j = 0; j < w; j++) {
      const diff = buf[j] - buf[j + tau];
      s += diff * diff;
    }
    d[tau] = s;
  }
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    running += d[tau];
    d[tau] = running ? (d[tau] * tau) / running : 1;
  }

  // The first dip below the threshold, followed down to its minimum.
  let tau = -1;
  for (let t = minTau; t < maxTau; t++) {
    if (d[t] < threshold) {
      while (t + 1 < maxTau && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return null;

  // Parabolic interpolation between neighbouring lags for sub-sample precision.
  const a = d[tau - 1], b = d[tau], c = d[tau + 1] ?? b;
  const den = a - 2 * b + c;
  const shift = den ? (a - c) / (2 * den) : 0;
  const hz = sampleRate / (tau + (Math.abs(shift) < 1 ? shift : 0));
  if (hz < minHz || hz > maxHz) return null;
  return { hz, clarity: Math.max(0, Math.min(1, 1 - b)) };
}

// The nearest note to a frequency, and how far off it is.
// midi: concert MIDI note number; cents: −50…+50 from it.
export function noteOf(hz: number, a4 = 440): { midi: number; cents: number } {
  const exact = 69 + 12 * Math.log2(hz / a4);
  const midi = Math.round(exact);
  return { midi, cents: (exact - midi) * 100 };
}

// "B♭3": concert name with octave (scientific pitch: middle C = C4).
export function concertName(midi: number): string {
  return `${MAJOR[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

// The note name as written for an instrument (no octave).
export function writtenName(midi: number, view: Transposition = 'c'): string {
  return MAJOR[(((midi + TRANSPOSITIONS[view].offset) % 12) + 12) % 12];
}
// …with the octave it's written in for that instrument ("C5" for a concert B♭3 on tenor sax).
export function writtenNote(midi: number, view: Transposition = 'c'): string {
  return `${writtenName(midi, view)}${Math.floor((midi + TRANSPOSITIONS[view].written) / 12) - 1}`;
}

/** A point of the trace: when (on its clock), and the note and cents (both null: a break). */
export interface TracePoint { t: number; cents: number | null; midi: number | null }
// The tuner's trace of the last few seconds of pitch. Its clock runs only while a note sounds, so
// a silence doesn't scroll what you played away: the line breaks there, and after a real pause
// (not a moment's dropout in a long note) the next note starts a little gap along.
export class PitchTrace {
  static GAP_MS = 400; // between phrases
  static PAUSE_MS = 250; // silent this long: a pause
  points: TracePoint[] = [];
  now = 0; // the clock: milliseconds of sound (and gaps)
  private at: number | null = null; // when (in real time) the last reading came
  private silentSince: number | null = null;
  constructor(private seconds = 10) {}
  add(t: number, reading: { midi: number; cents: number } | null): void {
    const dt = this.at == null ? 0 : Math.min(t - this.at, 200); // (a stall isn't sound)
    this.at = t;
    if (!reading) {
      if (this.silentSince == null) {
        this.silentSince = t;
        if (this.points.length) this.points.push({ t: this.now, cents: null, midi: null });
      }
      return;
    }
    if (this.silentSince != null) {
      if (t - this.silentSince >= PitchTrace.PAUSE_MS && this.points.length) this.now += PitchTrace.GAP_MS;
      else this.now += dt;
      this.silentSince = null;
    } else this.now += dt;
    this.points.push({ t: this.now, cents: reading.cents, midi: reading.midi });
    while (this.points.length && this.now - this.points[0].t > this.seconds * 1000) this.points.shift();
  }
  clear(): void {
    this.points = [];
    this.now = 0;
    this.at = this.silentSince = null;
  }
}

/**
 * How steady a note was, in cents from it: avg, on average (+ sharp); drift, from start to end along
 * its trend; wobble, the spread around that trend; score, 0–100 from the root-mean-square cents off
 * the note over the whole of it (all three together): 100 dead on, 2 points off for each cent.
 */
export interface Steadiness { avg: number; drift: number; wobble: number; score: number }
// A note's readings (seconds, cents) as running sums, for its steadiness: a straight line fitted
// through them gives the drift, and the spread around it the wobble.
export class PitchStats {
  private n = 0; private t0 = 0; private last = 0;
  private st = 0; private sc = 0; private stt = 0; private stc = 0; private scc = 0;
  add(ms: number, cents: number): void {
    if (!this.n) this.t0 = ms;
    const t = (ms - this.t0) / 1000;
    this.n++; this.last = t;
    this.st += t; this.sc += cents; this.stt += t * t; this.stc += t * cents; this.scc += cents * cents;
  }
  get steadiness(): Steadiness | null {
    const n = this.n;
    if (n < 5) return null;
    const mt = this.st / n, mc = this.sc / n;
    const vt = this.stt / n - mt * mt, cov = this.stc / n - mt * mc;
    const slope = vt > 1e-9 ? cov / vt : 0;
    const resid = Math.max(0, this.scc / n - mc * mc - slope * cov);
    const r1 = (x: number) => Math.round(x * 10) / 10 || 0; // (no −0)
    return { avg: r1(mc), drift: r1(slope * this.last), wobble: r1(Math.sqrt(resid)), score: Math.round(100 * Math.max(0, 1 - Math.sqrt(this.scc / n) / 50)) };
  }
}

/**
 * How loud a note was, in dB as the mic heard it (0 the most it can hear): avg, on average; spread, how far
 * it was from that all through (even: near 0); curve, its level in equal parts, start to end, from avg.
 */
export interface Loudness { avg: number; spread: number; curve: number[] }
export const dbOf = (rms: number): number => 20 * Math.log10(Math.max(rms, 1e-6));
// A note's readings (milliseconds, dB), for that. Its first and last moments, the attack and the release,
// aren't counted.
export class LevelStats {
  static EDGE_MS = 200;
  static PARTS = 8;
  private at: number[] = [];
  private db: number[] = [];
  add(ms: number, db: number): void { this.at.push(ms); this.db.push(db); }
  get loudness(): Loudness | null {
    const from = this.at[0] + LevelStats.EDGE_MS, to = this.at[this.at.length - 1] - LevelStats.EDGE_MS;
    const parts: number[][] = Array.from({ length: LevelStats.PARTS }, () => []), all: number[] = [];
    this.at.forEach((t, i) => {
      if (t < from || t > to) return;
      all.push(this.db[i]);
      parts[Math.min(LevelStats.PARTS - 1, Math.floor(((t - from) / (to - from || 1)) * LevelStats.PARTS))].push(this.db[i]);
    });
    if (to - from < 500 || all.length < LevelStats.PARTS) return null; // (too short to say)
    // (A part with no readings, when the phone was busy for a moment: as the one before.)
    parts.forEach((p, i) => { if (!p.length) p.push(...(parts[i - 1]?.length ? parts[i - 1] : parts.find((x) => x.length)!)); });
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length, avg = mean(all);
    const r1 = (x: number) => Math.round(x * 10) / 10 || 0;
    return { avg: r1(avg), spread: r1(Math.sqrt(mean(all.map((x) => (x - avg) ** 2)))), curve: parts.map((p) => r1(mean(p) - avg)) };
  }
}
const CHANGE_DB = 4; // less than this from one part to another is still even
/** What a note's volume did: even, a crescendo, a decrescendo, or one then the other; in words, with how much. */
export function shapeOf({ curve }: Loudness): { shape: 'even' | 'cresc' | 'decresc' | 'swell' | 'dip'; text: string } {
  const first = curve[0], last = curve[curve.length - 1], max = Math.max(...curve), min = Math.min(...curve);
  const dB = (x: number) => `${x > 0 ? '+' : '−'}${Math.round(Math.abs(x))} dB`;
  if (max - min < CHANGE_DB) return { shape: 'even', text: 'even' };
  if (max - first >= CHANGE_DB && max - last >= CHANGE_DB) return { shape: 'swell', text: `swell, ${dB(max - first)} then ${dB(last - max)}` };
  if (first - min >= CHANGE_DB && last - min >= CHANGE_DB) return { shape: 'dip', text: `dip, ${dB(min - first)} then ${dB(last - min)}` };
  return last > first ? { shape: 'cresc', text: `cresc, ${dB(last - first)}` } : { shape: 'decresc', text: `decresc, ${dB(last - first)}` };
}

/** How long a note lasted (or has so far), how steady, and (if its readings had levels) how loud: its concert MIDI note, milliseconds, whether it's still sounding. */
export interface NoteLength { midi: number; ms: number; sounding: boolean; steady: Steadiness | null; loud?: Loudness }
export type EndedNote = Pick<NoteLength, 'midi' | 'ms' | 'steady' | 'loud'>;
// The tuner's note-length timer: how long the note you're playing has lasted so far, then how
// long the last one lasted, until the next starts. It goes by real time (unlike the trace's clock,
// which skips silences and stalls). A note ends at the last moment it was heard, so the silence
// after it isn't counted; a dropout shorter than a pause (PitchTrace.PAUSE_MS) is part of the
// note. A different note heard only briefly (a detection glitch) doesn't start a new one. It keeps
// each note's steadiness from its readings' cents. Each note, as it ends, goes to onEnd (for
// saving long tones).
type Heard = { midi: number; start: number; heard: number; stats: PitchStats; levels: LevelStats };
const loud = (n: Heard) => { const l = n.levels.loudness; return l ? { loud: l } : {}; };
export class NoteTimer {
  static GLITCH_MS = 100; // a different note heard for less than this: a glitch
  private note: Heard | null = null; // sounding
  private maybe: Heard | null = null; // a different note, not yet heard long enough to count
  private ended: EndedNote | null = null;
  private silentSince: number | null = null;
  constructor(private onEnd: (note: EndedNote) => void = () => {}) {}
  add(t: number, reading: { midi: number; cents?: number; db?: number } | null): void {
    if (!reading) {
      this.silentSince ??= t;
      if (t - this.silentSince >= PitchTrace.PAUSE_MS) this.end();
      return;
    }
    if (this.silentSince != null && t - this.silentSince >= PitchTrace.PAUSE_MS) this.end();
    this.silentSince = null;
    if (this.note?.midi === reading.midi) {
      this.note.heard = t;
      if (reading.cents != null) this.note.stats.add(t, reading.cents);
      if (reading.db != null) this.note.levels.add(t, reading.db);
      this.maybe = null;
      return;
    }
    if (this.maybe?.midi !== reading.midi) this.maybe = { midi: reading.midi, start: t, heard: t, stats: new PitchStats(), levels: new LevelStats() };
    this.maybe.heard = t;
    if (reading.cents != null) this.maybe.stats.add(t, reading.cents);
    if (reading.db != null) this.maybe.levels.add(t, reading.db);
    if (this.maybe.heard - this.maybe.start >= NoteTimer.GLITCH_MS) {
      const next = this.maybe;
      this.end();
      this.note = next;
    }
  }
  // The note sounding, or else the last one (null before any).
  get length(): NoteLength | null {
    if (this.note) return { midi: this.note.midi, ms: this.note.heard - this.note.start, sounding: true, steady: this.note.stats.steadiness, ...loud(this.note) };
    return this.ended && { ...this.ended, sounding: false };
  }
  clear(): void {
    this.note = this.maybe = this.ended = this.silentSince = null;
  }
  // The note sounding ends now (the tuner stopping).
  end(): void {
    const n = this.note;
    this.note = this.maybe = null;
    if (!n) return;
    this.ended = { midi: n.midi, ms: n.heard - n.start, steady: n.stats.steadiness, ...loud(n) };
    this.onEnd({ ...this.ended });
  }
}
