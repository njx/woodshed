import { holdAudio } from './audiosession.js';
import { store } from './store.js';
import { uid } from './util.js';
import { mediaPut, mediaGet, mediaDelete, mediaKeys, kvGet, kvSet, partPut, takeParts, partsDelete, partTakes } from './db.js';
import { dateStr, daysBetween } from './dates.js';
import type { Clip, DateStr, State } from './types.js';

// Recorded clips. The Blob lives in IndexedDB's media store; diary entries carry the metadata:
//   entry.media = [{ id, kind: 'audio' | 'video', mime, ms, size }]
// Clips are only in a backup exported with them (see backup.ts); each can be saved or shared on its own.

// The first format this browser can record: Safari records MP4/AAC, Chrome and Firefox WebM/Opus.
const FORMATS = {
  audio: ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'],
  video: ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'],
};
export function pickMime(kind: Clip['kind'], isSupported: (type: string) => boolean | undefined = (t) => globalThis.MediaRecorder?.isTypeSupported?.(t)): string {
  return FORMATS[kind].find((t) => isSupported(t)) || '';
}

export function canRecord(): boolean {
  // (mediaDevices is missing outside a secure context, whatever the DOM types say)
  return !!((globalThis.navigator?.mediaDevices as Partial<MediaDevices> | undefined)?.getUserMedia && globalThis.MediaRecorder && globalThis.indexedDB);
}

// Instrument-friendly capture: the phone's voice processing (echo cancellation, noise
// suppression, automatic gain) smears sustained notes and pumps the volume, so turn it off.
// mic: a microphone's deviceId, or null for the phone's default.
export function constraints(kind: Clip['kind'], facingMode = 'user', mic: string | null = null): MediaStreamConstraints {
  // One channel: an iPhone with voice processing off can otherwise give two, with the sound only in
  // the left, so takes played back in one ear. (The recorder also makes them mono; see recorder.js.)
  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 }, ...(mic ? { deviceId: { exact: mic } } : {}) };
  if (kind === 'audio') return { audio };
  return { audio, video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } } };
}

// The mics there are (named once the mic's been allowed), and the one a stream has.
export async function listMics(): Promise<{ id: string; label: string }[]> {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
      .map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
  } catch {
    return [];
  }
}
export const trackMic = (s: MediaStream | null): string | null => s?.getAudioTracks()[0]?.getSettings?.().deviceId || null;
// Of those, the mic to listen with: the one picked in the recorder (found by name: iOS can give
// mics new ids, and the old id would quietly fall back to the earbuds'), or else the phone's own.
// With earbuds in, the phone would switch to their mic: worse for an instrument, and it takes the
// earbuds off playing, so the metronome goes to the speaker.
export function wantedMic<M extends { label: string }>(mics: M[]): M | undefined {
  const s = store.state.settings;
  return s.recordMicLabel ? mics.find((m) => m.label === s.recordMicLabel) : mics.find((m) => /iphone|ipad|built-?in|internal/i.test(m.label));
}
// The mic, opened for listening (the tuner): that one, or the phone's default if it isn't there.
export async function openMic(): Promise<MediaStream> {
  const open = (id: string | null) => navigator.mediaDevices.getUserMedia({ audio: constraints('audio', 'user', id).audio });
  const want = async () => { const mics = await listMics(); return mics.length > 1 ? wantedMic(mics)?.id ?? null : null; };
  const first = await want();
  const s = await open(first).catch((err) => (first && err.name !== 'NotAllowedError' ? open(null) : Promise.reject(err)));
  if (first) return s;
  // (The first time, mics are named only once it's allowed: then the one wanted, if it's another.)
  const id = await want();
  if (!id || id === trackMic(s)) return s;
  s.getTracks().forEach((tr) => tr.stop());
  return open(id).catch(() => open(null));
}

// Recordings being saved (the file, then the note): an update mustn't reload the app meanwhile.
let saving = 0;
export const savingMedia = (): boolean => saving > 0;
export async function whileSaving<T>(fn: () => T | Promise<T>): Promise<T> {
  saving++;
  try { return await fn(); } finally { saving--; }
}

export async function saveClip(blob: Blob, kind: Clip['kind'], ms: number, id = uid()): Promise<Clip> {
  const clip: Clip = { id, kind, mime: blob.type, ms: Math.round(ms), size: blob.size };
  await mediaPut(clip.id, blob);
  return clip;
}

// A take as it's recorded: each piece (a second or so) stored as it comes, so a long take isn't
// all held in memory, and one cut off (the app closed, or the phone out of memory) is found next
// time (recoverTakes). Put together from storage at the end, and stored as a clip with its id.
export class TakeWriter {
  readonly id = uid();
  private held = new Map<number, Blob>(); // pieces not stored (yet, or ever: storage full)
  private count = 0;
  private writes: Promise<unknown>[] = [];
  constructor(private type: string) {}
  add(blob: Blob): void {
    if (!blob.size) return;
    const i = this.count++;
    this.held.set(i, blob);
    this.writes.push(partPut(this.id, i, { type: this.type, blob }).then(() => this.held.delete(i), () => {}));
  }
  /** The whole take. Throws if a stored piece can't be read back (it's still there, for next time). */
  async blob(): Promise<Blob> {
    await Promise.all(this.writes);
    const stored = this.held.size < this.count ? await takeParts(this.id) : new Map<number, { blob: Blob }>();
    const pieces: Blob[] = [];
    for (let i = 0; i < this.count; i++) {
      const b = this.held.get(i) ?? stored.get(i)?.blob;
      if (!b) throw new Error(`Piece ${i} of the take is missing`);
      pieces.push(b);
    }
    return new Blob(pieces, { type: this.type });
  }
  /** Stored as a clip (or let go): the pieces aren't needed. */
  done(): void { partsDelete(this.id).catch(() => {}); }
}

// Takes cut off before they were stored as clips: stored now, each in a note of its own (as is one
// stored whose note wasn't saved). The ids put in notes.
export async function recoverTakes(addEntry: (entry: { text: string; media: Clip[]; take: boolean }) => unknown): Promise<string[]> {
  const out: string[] = [];
  try {
    for (const id of await partTakes()) {
      let blob = await mediaGet(id);
      if (!blob) {
        const parts = await takeParts(id);
        const pieces = [...parts.keys()].sort((a, b) => a - b).map((i) => parts.get(i)!);
        if (pieces.length) await mediaPut(id, (blob = new Blob(pieces.map((p) => p.blob), { type: pieces[0].type })));
      }
      if (blob && orphanIds(store.state, [id]).length) {
        addEntry({ text: 'Recovered recording', media: [await clipOf(id, blob)], take: true });
        out.push(id);
      }
      await partsDelete(id);
    }
  } catch (err) {
    console.warn('Couldn’t recover recordings', err);
  }
  return out;
}

// A stored recording's clip (its length read from the file).
async function clipOf(id: string, blob: Blob): Promise<Clip> {
  const kind = (blob.type || '').startsWith('video') ? 'video' : 'audio';
  const ms = await new Promise<number>((resolve) => {
    if (typeof document === 'undefined') return resolve(0);
    const el = document.createElement(kind);
    const url = URL.createObjectURL(blob);
    const done = (v: number) => { URL.revokeObjectURL(url); resolve(v); };
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration * 1000 : 0);
    el.onerror = () => done(0);
    setTimeout(() => done(0), 3000);
    el.preload = 'metadata';
    el.src = url;
  });
  return { id, kind, mime: blob.type || '', ms: Math.round(ms), size: blob.size };
}

export async function clipUrl(clip: Clip): Promise<string | null> {
  const blob = await mediaGet(clip.id).catch(() => null);
  return blob ? URL.createObjectURL(blob) : null;
}

// What its file's name ends with.
const EXTENSIONS: [RegExp, string][] = [[/mpeg|mp3/, 'mp3'], [/wav/, 'wav'], [/flac/, 'flac'], [/aiff/, 'aif'], [/aac/, 'aac'], [/ogg/, 'ogg']]; // (files added to slow down)
export const clipExt = (clip: Clip, blob: Blob): string => {
  const type = clip.mime || blob.type;
  return /mp4|m4a/.test(type) ? (clip.kind === 'audio' ? 'm4a' : 'mp4') : EXTENSIONS.find(([re]) => re.test(type))?.[1] ?? 'webm';
};
export async function clipFile(clip: Clip, name: string): Promise<File | null> {
  const blob = await mediaGet(clip.id);
  if (!blob) return null;
  return new File([blob], `${name}.${clipExt(clip, blob)}`, { type: blob.type });
}

/** Every clip the data refers to: in notes, and recordings to slow down. */
export const clipsIn = (state: State): Clip[] => [...(state.diary || []).flatMap((e) => e.media || []), ...(state.tracks || []).map((t) => t.clip)];

// Clip ids no diary entry refers to (e.g. after deleting a note). Deleting notes doesn't
// remove the clip right away, so Undo can bring it back; this clears them out later.
export function orphanIds(state: State, keys: string[]): string[] {
  const used = new Set(clipsIn(state).map((m) => m.id));
  return keys.filter((k) => !used.has(k));
}

// Recordings no note refers to (a note deleted, or — rarely — a note that didn't get saved) are
// kept for a while before they're deleted, and can be restored from Settings until then.
const ORPHANS = 'orphans'; // { clip id: date first seen without a note }
const KEEP_DAYS = 30;
export async function cleanupMedia(): Promise<void> {
  try {
    // (A recording an earlier copy of the data refers to stays, for putting that copy back.)
    const copies: { state?: State }[] = (await kvGet('copies').catch(() => null)) || [];
    const kept = new Set(copies.flatMap((c) => (c.state ? clipsIn(c.state).map((m) => m.id) : [])));
    const orphans = orphanIds(store.state, await mediaKeys()).filter((id) => !kept.has(id));
    const seen: Record<string, DateStr> = (await kvGet(ORPHANS).catch(() => null)) || {};
    const today = dateStr();
    const next: Record<string, DateStr> = {};
    for (const id of orphans) {
      const first = seen[id] || today;
      if (daysBetween(first, today) >= KEEP_DAYS) await mediaDelete(id);
      else next[id] = first;
    }
    await kvSet(ORPHANS, next);
  } catch {
    // No media store (e.g. IndexedDB unavailable): nothing to clean up.
  }
}

// Recordings not in any note, still kept: ids.
export async function strayClips(): Promise<string[]> {
  try { return orphanIds(store.state, await mediaKeys()); } catch { return []; }
}

// Puts stray recordings back, each in a note of its own ("Recovered recording"). Returns how many.
export async function restoreStrayClips(addEntry: (entry: { text: string; media: Clip[]; take: boolean }) => unknown): Promise<number> {
  let n = 0;
  const seen: Record<string, DateStr> = (await kvGet(ORPHANS).catch(() => null)) || {};
  for (const id of await strayClips()) {
    if (!orphanIds(store.state, [id]).length) continue; // (in a note by now)
    const blob = await mediaGet(id).catch(() => null);
    if (!blob) continue;
    const clip = await clipOf(id, blob);
    if (!orphanIds(store.state, [id]).length) continue;
    addEntry({ text: 'Recovered recording', media: [clip], take: true });
    delete seen[id]; // in a note again: if it's ever let go, its 30 days start afresh
    n++;
  }
  await kvSet(ORPHANS, seen).catch(() => {});
  return n;
}

export function mediaStats(state: State): { count: number; bytes: number } {
  const clips = [...new Map(clipsIn(state).map((c) => [c.id, c])).values()];
  return { count: clips.length, bytes: clips.reduce((n, c) => n + (c.size || 0), 0) };
}

export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function fmtSize(bytes: number): string {
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
  return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
}

// While a recording plays (an <audio> or <video> element), the audio session is for playback, so
// the iPhone uses the loudspeaker rather than the earpiece. (The mic in use — tuner or recorder —
// still wins.) Returns the element.
export function playOnSpeaker<T extends HTMLMediaElement>(el: T): T {
  let release: (() => void) | null = null;
  const done = () => { release?.(); release = null; };
  el.addEventListener('play', () => { if (!release) release = holdAudio('playback'); });
  el.addEventListener('pause', done);
  el.addEventListener('ended', done);
  el.addEventListener('emptied', done);
  return el;
}
