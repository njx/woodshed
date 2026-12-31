import { store } from './store.js';
import { getListenKey, hasListenKey } from './assistant/key.js';

// Turning speech into text with Google's Gemini, for talking to the assistant: more accurate than the
// phone's own, with the user's own Gemini key (see assistant/key.ts), and only if they've set one. The
// recording is sent to Google, with some tune names to listen out for. (See ui/listen.ts, which records.)

const MODEL = 'gemini-3.5-transcribe';
const API = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}`;
export const RATE = 16000; // samples a second: enough for speech, and small to send
const WAIT_MS = 20000;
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
async function refused(res: Response): Promise<ListenError> {
  const body = await res.text();
  let says = '';
  try { says = JSON.parse(body).error?.message ?? ''; } catch { /* (not JSON) */ }
  if (body.includes('API_KEY_INVALID')) return new ListenError('Google doesn’t recognize that key');
  if (body.includes('REFERRER_BLOCKED')) return new ListenError('the key doesn’t allow this website');
  if (res.status === 429) return new ListenError('Google says that’s too much for now', true);
  if (res.status >= 500) return new ListenError('Google is having trouble', true);
  return new ListenError(says ? `Google says “${says.slice(0, 200)}”` : `Google answered with an error (${res.status})`);
}
async function ask(url: string, key: string, body?: unknown): Promise<Response> {
  const stop = new AbortController(), late = setTimeout(() => stop.abort(), WAIT_MS);
  try {
    return await fetch(url, { method: body ? 'POST' : 'GET', signal: stop.signal, headers: { 'x-goog-api-key': key, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  } catch {
    throw new ListenError('couldn’t reach Google', true);
  } finally {
    clearTimeout(late);
  }
}

/** Whether a key can use it. Throws why not. */
export async function checkKey(key: string): Promise<void> {
  const res = await ask(API, key);
  if (!res.ok) throw await refused(res);
}

/** Tunes and exercises they may well name: today's, then the ones played lately. */
export function likelyNames(most = 80): string[] {
  const name = new Map(store.state.items.map((t) => [t.id, t.name]));
  const ids = [...(store.state.plan?.items ?? []).map((i) => i.itemId), ...store.state.log.map((e) => e.itemId).reverse()];
  return [...new Set(ids.map((id) => name.get(id)).filter((n): n is string => !!n))].slice(0, most);
}

/** The recording as sound to send, one channel at RATE, from so far in (ms): null if nothing was said. */
export async function heardIn(recording: Blob, from = 0): Promise<Float32Array | null> {
  const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await recording.arrayBuffer());
  const x = sound.getChannelData(0).subarray(Math.max(0, Math.round((from / 1000) * RATE)));
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak < QUIET) return null;
  const up = Math.min(20, 0.9 / peak); // (a phone some way off records speech quietly)
  return x.map((v) => v * up);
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
  const key = await getListenKey(), data = base64(wav(sound));
  // Smart: without the ums, repeats and false starts.
  const settings = { mode: 'SMART', languageCodes: [navigator.language || 'en-US'], customVocabulary: likelyNames() };
  const send = (audioTranscriptionConfig: object) => ask(`${API}:generateContent`, key, {
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data } }] }],
    generationConfig: { audioTranscriptionConfig },
  });
  let res = await send(settings);
  if (res.status === 400) {
    const why = await refused(res.clone());
    if (!/recognize that key/.test(why.message)) res = await send({}); // (it may be one of the settings it won't take)
  }
  if (!res.ok) throw await refused(res);
  const k = kept();
  keep({ ...k, seconds: k.seconds + sound.length / RATE });
  const parts = ((await res.json()).candidates?.[0]?.content?.parts ?? []) as { text?: string; thought?: boolean; audioTranscription?: { text?: string } }[];
  return parts.filter((p) => !p.thought).map((p) => p.text ?? p.audioTranscription?.text ?? '').join('').trim();
}
