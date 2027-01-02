import { acquireAudio, audioRan, onAudioReset, type Audio } from './audio.js';
import { within } from './util.js';
import { getVoiceKey, hasVoiceKey } from './assistant/key.js';

// Google's voices (Cloud Text-to-Speech, Chirp 3 HD), for reading the assistant's replies with more
// life than the phone's own: with the user's own Google key (see assistant/key.ts), and only if
// they've set one. What's read is sent to Google. See voice.ts, which goes back to the phone's voice
// when this can't.

const SPEAK = 'https://texttospeech.googleapis.com/v1/text:synthesize';
// Google's word for each voice; the calmer ones first.
export const VOICES = {
  Charon: 'informative', Schedar: 'even', Algieba: 'smooth', Umbriel: 'easy-going', Iapetus: 'clear', Sadaltager: 'knowledgeable',
  Gacrux: 'mature', Despina: 'smooth', Vindemiatrix: 'gentle', Achernar: 'soft', Sulafat: 'warm',
  Kore: 'firm', Orus: 'firm', Leda: 'youthful', Zephyr: 'bright', Puck: 'upbeat',
} as const;
export type GoogleVoice = keyof typeof VOICES;
const FIRST: GoogleVoice = 'Kore'; // until one's chosen
// How fast it talks (1: as the voice does by itself).
export const PACES = [[0.9, 'Slower'], [1, 'Normal'], [1.1, 'Faster']] as const;
export type Pace = (typeof PACES)[number][0];

// Google charges past a million characters a month: this stops short of that, by this device's count.
export const FREE = 1_000_000;
const ENOUGH = 950_000;
const WAIT_MS = 10000; // for Google to answer
const LATE_MS = 4000; // longer than it should take to play: the phone isn't playing it
const AHEAD = 3; // how many pieces to have ready, or on their way
const LONGEST = 300; // characters in a piece (Google turns down very long sentences)

// The voice chosen (null: the phone's), its pace, and the characters read this month: remembered on this device.
const KEPT = 'woodshed.voice';
interface Kept { voice: GoogleVoice | null; pace: Pace; month: string; chars: number }
const thisMonth = () => new Date().toISOString().slice(0, 7);
function kept(): Kept {
  let k: Partial<Kept> | null = null;
  try { k = JSON.parse(localStorage.getItem(KEPT) || 'null'); } catch { /* (none) */ }
  const voice = k?.voice === null ? null : k?.voice && Object.hasOwn(VOICES, k.voice) ? k.voice : FIRST;
  const pace = PACES.find(([p]) => p === k?.pace)?.[0] ?? 1;
  const chars = k?.month === thisMonth() && Number.isFinite(k.chars) ? k.chars! : 0;
  return { voice, pace, month: thisMonth(), chars };
}
function keep(k: Kept) { try { localStorage.setItem(KEPT, JSON.stringify(k)); } catch { /* (for now, then) */ } }

export const chosenVoice = (): GoogleVoice | null => kept().voice;
export const chooseVoice = (voice: GoogleVoice | null): void => keep({ ...kept(), voice });
export const chosenPace = (): Pace => kept().pace;
export const choosePace = (pace: Pace): void => keep({ ...kept(), pace });
export const charsUsed = (): number => kept().chars;
export const usedUp = (): boolean => charsUsed() >= ENOUGH;
/** Whether replies are to be read with one of Google's voices. */
export const googleOn = (): boolean => hasVoiceKey() && !!chosenVoice() && !usedUp();

/** The website a Google key can be limited to. None in the iPhone app: its page isn't on one (woodshed://app). */
export const keySite = (): string | null => (location.origin.startsWith('http') ? `${location.origin}/*` : null);

/** Why it didn't work, to tell the user ('' for nothing they can do about). */
export class VoiceError extends Error {}
function reason(status: number, body: string): string {
  const has = (code: string) => body.includes(code);
  if (has('API_KEY_INVALID')) return 'Google doesn’t recognize that key';
  if (has('REFERRER_BLOCKED')) return keySite() ? `the key doesn’t allow this website (${keySite()})` : 'the key is limited to a website, so it can’t be used in this app: it needs one that isn’t';
  if (has('API_KEY_SERVICE_BLOCKED')) return 'the key doesn’t allow Cloud Text-to-Speech';
  if (has('SERVICE_DISABLED')) return 'Cloud Text-to-Speech isn’t enabled in that Google project';
  if (has('BILLING_DISABLED')) return 'that Google project has no billing set up';
  if (status === 429) return 'Google says that’s too much at once';
  return `Google answered with an error (${status})`;
}

/** Some words, as sound (an MP3). key: one to try, instead of the one that's kept. */
export async function synthesize(text: string, { voice = chosenVoice() ?? FIRST, key, signal }: { voice?: GoogleVoice; key?: string; signal?: AbortSignal } = {}): Promise<ArrayBuffer> {
  const stop = new AbortController(), abort = () => stop.abort();
  signal?.addEventListener('abort', abort);
  const late = setTimeout(abort, WAIT_MS);
  try {
    const res = await fetch(SPEAK, {
      method: 'POST',
      signal: stop.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key ?? (await getVoiceKey()) },
      body: JSON.stringify({ input: { text }, voice: { languageCode: 'en-US', name: `en-US-Chirp3-HD-${voice}` }, audioConfig: { audioEncoding: 'MP3', speakingRate: chosenPace() } }),
    });
    if (!res.ok) throw new VoiceError(reason(res.status, await res.text()));
    const { audioContent } = await res.json();
    const k = kept();
    keep({ ...k, chars: k.chars + text.length });
    return Uint8Array.from(atob(audioContent), (c) => c.charCodeAt(0)).buffer;
  } catch (err) {
    throw err instanceof VoiceError ? err : new VoiceError('couldn’t reach Google');
  } finally {
    clearTimeout(late);
    signal?.removeEventListener('abort', abort);
  }
}

/**
 * Text in pieces to ask for: the first sentence alone (so it starts soon), then a few together. Without
 * exclamation marks, which make it perky.
 */
export function pieces(text: string): string[] {
  const out: string[] = [];
  for (let s of text.replace(/\?!+|!+\?/g, '?').replace(/!+/g, '.').split(/(?<=[.!?…:]["”’)]*)\s+|\n+/)) {
    s = s.trim();
    if (!s) continue;
    if (!/[.!?…:;,]["”’)]*$/.test(s)) s += '.';
    while (s.length > LONGEST) {
      const part = s.slice(0, LONGEST), at = Math.max(part.lastIndexOf(', '), part.lastIndexOf('; '));
      const cut = at > LONGEST / 3 ? at + 1 : part.lastIndexOf(' ') > 0 ? part.lastIndexOf(' ') : LONGEST;
      out.push(s.slice(0, cut).trim());
      s = s.slice(cut).trim();
    }
    if (out.length > 1 && out[out.length - 1].length + s.length < LONGEST) out[out.length - 1] += ` ${s}`;
    else out.push(s);
  }
  return out;
}

/**
 * Call from a tap: sound that comes later (when a reply arrives) is only let start after one. Once will do:
 * the tap that sends what was said is just as the last words come in, which starting audio could cut off.
 */
export function wakeAudio(): void {
  if (audioRan()) return;
  try { const a = acquireAudio(); setTimeout(a.release, 1000); } catch { /* no audio */ }
}

// Plays one piece, to its end (or until it's stopped).
const play = (audio: Audio, sound: AudioBuffer, signal: AbortSignal) => new Promise<void>((done, fail) => {
  const out = audio.output(), src = audio.ctx.createBufferSource();
  const over = (err?: Error) => {
    clearTimeout(late);
    offReset();
    signal.removeEventListener('abort', stopped);
    out.disconnect();
    if (err) fail(err); else done();
  };
  const stopped = () => over();
  const late = setTimeout(() => over(new VoiceError('')), sound.duration * 1000 + LATE_MS);
  const offReset = onAudioReset(() => over(new VoiceError('')));
  signal.addEventListener('abort', stopped);
  src.buffer = sound;
  src.connect(out);
  src.onended = stopped;
  src.start();
});

// Reads what it's given, one piece after another.
export class GoogleSpeech {
  private queue: { text: string; sound?: Promise<AudioBuffer> }[] = [];
  private control = new AbortController();
  private audio: Audio | null = null;
  // changed: told when it starts or stops speaking; failed: it couldn't go on, with what's left to
  // read and why.
  constructor(private changed: () => void, private failed: (rest: string[], why: string) => void) {}

  get speaking(): boolean { return this.queue.length > 0; }

  say(text: string): void {
    const going = this.speaking;
    this.queue.push(...pieces(text).map((t) => ({ text: t })));
    if (going) this.ready();
    else if (this.speaking) { this.run(); this.changed(); }
  }
  stop(): void {
    const going = this.speaking;
    this.control.abort();
    this.queue = [];
    this.release();
    if (going) this.changed();
  }

  private release() {
    this.audio?.release();
    this.audio = null;
  }
  // The next few pieces, asked for.
  private ready() {
    for (const p of this.queue.slice(0, AHEAD)) {
      if (p.sound || !this.audio) continue;
      const { ctx } = this.audio;
      p.sound = within(WAIT_MS * 1.5, synthesize(p.text, { signal: this.control.signal }).then((bytes) => ctx.decodeAudioData(bytes)));
      p.sound.catch(() => {}); // (seen when it's its turn)
    }
  }
  private async run() {
    const { signal } = this.control;
    try {
      const audio = (this.audio = acquireAudio('playback')); // (heard with the silent switch on, like the metronome)
      while (this.queue.length) {
        this.ready();
        const sound = await this.queue[0].sound!;
        if (signal.aborted) return;
        await play(audio, sound, signal);
        if (signal.aborted) return;
        this.queue.shift();
      }
      this.release();
      this.changed();
    } catch (err) {
      if (signal.aborted) return;
      const rest = this.queue.map((p) => p.text);
      this.control.abort();
      this.queue = [];
      this.release();
      this.failed(rest, err instanceof VoiceError ? err.message : '');
    }
  }
}
