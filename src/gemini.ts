import { store } from './store.js';
import { getListenKey, hasListenKey } from './assistant/key.js';
import { within } from './util.js';

// Turning speech into text with Google's Gemini, for talking to the assistant: more accurate than the
// phone's own, with the user's own Gemini key (see assistant/key.ts), and only if they've set one. The
// recording is sent to Google, with some tune names to listen out for. (See ui/listen.ts, which records.)

const MODEL = 'gemini-3.5-transcribe';
const API = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}`;
export const RATE = 16000; // samples a second: enough for speech, and small to send
const WAIT_MS = 20000; // for an answer, all of it; and for a long recording, a little more:
const WAIT_A_SECOND_MS = 400; // for each second of it
const STEP_MS = 8000; // for what the phone itself does
const QUIET = 0.01; // the loudest it got (0–1): under this, nothing was said
export const DOLLARS_A_MINUTE = 0.005; // Google's own estimate

// Whether it's chosen, and the seconds sent this month: remembered on this device.
const KEPT = 'woodshed.listen';
interface Kept { phone: boolean; month: string; seconds: number }
const thisMonth = () => new Date().toISOString().slice(0, 7);
function kept(): Kept {
  let k: Partial<Kept> | null = null;
  try { k = JSON.parse(localStorage.getItem(KEPT) || 'null'); } catch { /* (none) */ }
  return { phone: k?.phone === true, month: thisMonth(), seconds: k?.month === thisMonth() && Number.isFinite(k.seconds) ? k.seconds! : 0 };
}
function keep(k: Kept) { try { localStorage.setItem(KEPT, JSON.stringify(k)); } catch { /* (for now, then) */ } }
export const choosePhone = (phone: boolean): void => keep({ ...kept(), phone });
export const secondsSent = (): number => kept().seconds;
/** Whether what's said is to go to Gemini. */
export const geminiOn = (): boolean => hasListenKey() && !kept().phone;

/** Why it didn't work, to tell the user. again: worth trying the same recording again. */
export class ListenError extends Error {
  constructor(message: string, readonly again = false) { super(message); }
}
interface Answer { status: number; body: string }
const good = (a: Answer) => a.status >= 200 && a.status < 300;
function refused({ status, body }: Answer): ListenError {
  let says = '';
  try { says = JSON.parse(body).error?.message ?? ''; } catch { /* (not JSON) */ }
  if (body.includes('API_KEY_INVALID')) return new ListenError('Google doesn’t recognize that key');
  if (body.includes('REFERRER_BLOCKED')) return new ListenError('the key doesn’t allow this website');
  if (status === 429) return new ListenError('Google says that’s too much for now', true);
  if (status >= 500) return new ListenError('Google is having trouble', true);
  return new ListenError(says ? `Google says “${says.slice(0, 200)}”` : `Google answered with an error (${status})`);
}
// (The whole answer is waited for here, so none of it can keep it waiting for good.)
async function ask(url: string, key: string, body?: unknown, wait = WAIT_MS): Promise<Answer> {
  const stop = new AbortController();
  const answer = async () => {
    const res = await fetch(url, { method: body ? 'POST' : 'GET', signal: stop.signal, headers: { 'x-goog-api-key': key, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, body: await res.text() };
  };
  try {
    return await within(wait, answer());
  } catch (err) {
    stop.abort();
    throw new ListenError((err as Error).message === 'timeout' ? 'Google took too long to answer' : 'couldn’t reach Google', true);
  }
}

/** Whether a key can use it. Throws why not. */
export async function checkKey(key: string): Promise<void> {
  const res = await ask(API, key);
  if (!good(res)) throw refused(res);
}

/** Tunes and exercises they may well name: today's, then the ones played lately. */
export function likelyNames(most = 80): string[] {
  const name = new Map(store.state.items.map((t) => [t.id, t.name]));
  const ids = [...(store.state.plan?.items ?? []).map((i) => i.itemId), ...store.state.log.map((e) => e.itemId).reverse()];
  return [...new Set(ids.map((id) => name.get(id)).filter((n): n is string => !!n))].slice(0, most);
}

/** The recording as sound to send, one channel at RATE, from so far in (ms): null if nothing was said. */
export async function heardIn(recording: Blob, from = 0): Promise<Float32Array | null> {
  const sound = await within(STEP_MS, recording.arrayBuffer().then((bytes) => new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes)));
  return louder(sound.getChannelData(0).subarray(Math.max(0, Math.round((from / 1000) * RATE))));
}
/** The same, from sound as the mic gave it. */
export const heardFrom = (sound: Float32Array, rate: number): Float32Array | null => louder(resampled(sound, rate));
// Turned up, or null if there's nothing there.
function louder(x: Float32Array): Float32Array | null {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak < QUIET) return null;
  const up = Math.min(20, 0.9 / peak); // (a phone some way off records speech quietly)
  return x.map((v) => v * up);
}
/** Sound at RATE instead of another: without what's too high for it, which would come out as noise. */
export function resampled(x: Float32Array, from: number): Float32Array {
  if (from === RATE) return x;
  const step = from / RATE, cut = Math.min(1, 1 / step) * 0.92, reach = Math.ceil(8 / cut);
  const out = new Float32Array(Math.floor(x.length / step));
  for (let i = 0; i < out.length; i++) {
    const at = i * step, first = Math.max(0, Math.ceil(at - reach)), last = Math.min(x.length - 1, Math.floor(at + reach));
    let sum = 0;
    for (let j = first; j <= last; j++) {
      const d = j - at, a = Math.PI * d * cut;
      sum += x[j] * (d ? Math.sin(a) / a : 1) * (0.5 + 0.5 * Math.cos((Math.PI * d) / (reach + 1)));
    }
    out[i] = sum * cut;
  }
  return out;
}
/** As a WAV file (16-bit). */
export function wav(x: Float32Array, rate = RATE): Uint8Array<ArrayBuffer> {
  const out = new DataView(new ArrayBuffer(44 + x.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); out.setUint32(4, 36 + x.length * 2, true); text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  text(36, 'data'); out.setUint32(40, x.length * 2, true);
  x.forEach((v, i) => out.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, v)) * 32767), true));
  return new Uint8Array(out.buffer);
}
function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** What was said ('' if it made nothing of it). Throws a ListenError. */
export async function transcribe(sound: Float32Array): Promise<string> {
  const key = await within(STEP_MS, getListenKey()).catch(() => { throw new ListenError('the key couldn’t be read', true); }), data = base64(wav(sound));
  // Smart: without the ums, repeats and false starts.
  const settings = { mode: 'SMART', languageCodes: [navigator.language || 'en-US'], customVocabulary: likelyNames() };
  const send = (audioTranscriptionConfig: object) => ask(`${API}:generateContent`, key, {
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data } }] }],
    generationConfig: { audioTranscriptionConfig },
  }, WAIT_MS + (sound.length / RATE) * WAIT_A_SECOND_MS);
  let res = await send(settings);
  if (res.status === 400) {
    if (!/recognize that key/.test(refused(res).message)) res = await send({}); // (it may be one of the settings it won't take)
  }
  if (!good(res)) throw refused(res);
  const k = kept();
  keep({ ...k, seconds: k.seconds + sound.length / RATE });
  const parts = (JSON.parse(res.body).candidates?.[0]?.content?.parts ?? []) as { text?: string; thought?: boolean; audioTranscription?: { text?: string } }[];
  return parts.filter((p) => !p.thought).map((p) => p.text ?? p.audioTranscription?.text ?? '').join('').trim();
}
