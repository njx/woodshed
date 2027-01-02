import { holdAudio } from './audiosession.js';
import { GoogleSpeech, googleOn, wakeAudio } from './googlevoice.js';

// Reading the assistant's replies aloud, with the phone's own voice (speechSynthesis): free, and
// on the device; or with one of Google's, if the user has set that up (googlevoice.ts), and the phone's
// when that can't. A reply is read a sentence at a time as it arrives, so it starts before it's done.

export const canSpeak = 'speechSynthesis' in globalThis && 'SpeechSynthesisUtterance' in globalThis;
const START_WAIT_MS = 4000;

// The iPhone only lets an app speak later on (when a reply arrives) once it has spoken from a tap:
// something silent, said the first time a tap sends what was heard (not while it's listening, which
// speaking can cut off).
let primed = false;
export function primeSpeech(): void {
  if (googleOn()) wakeAudio();
  if (!canSpeak || primed) return;
  primed = true;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  speechSynthesis.speak(u);
}

const ROMAN: Record<string, string> = { i: 'one', ii: 'two', iii: 'three', iv: 'four', v: 'five', vi: 'six', vii: 'seven' };
const NUMERAL = '[♭♯]?(?:vii|iii|vi|iv|ii|v|i)';
const PROGRESSION = new RegExp(`(?<![\\p{L}\\d])${NUMERAL}(?:[-–—]${NUMERAL})+(?![\\p{L}\\d])`, 'giu');

/** A reply as it should be said: no markup, and music symbols as words (B♭m7 → B flat minor 7). */
export function speakable(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const item = /^\s*[-•*]\s+(.*)$/.exec(line);
      const s = (item ? item[1] : line).trim();
      return item && s && !/[.!?:;,]$/.test(s) ? `${s}.` : s; // (a pause after each thing in a list)
    })
    .join('\n')
    .replace(/\*+/g, '')
    .replace(PROGRESSION, (run) => run.split(/[-–—]/).map((n) => n.replace(/[a-z]+/i, (r) => ` ${ROMAN[r.toLowerCase()]}`)).join(' '))
    .replace(/(?<![\p{L}])([A-G])([♭♯#]?)(maj|Δ|m(?=\d|(?![\p{L}])))/gu, (_, n, acc, q) => `${n}${acc}${q === 'm' ? ' minor ' : ' major '}`)
    .replace(/Δ/g, ' major ')
    .replace(/ø7?/g, ' half diminished ')
    .replace(/°/g, ' diminished ')
    .replace(/(?<![\p{L}])([A-G])#/gu, '$1♯')
    .replace(/♭/g, ' flat ')
    .replace(/♯/g, ' sharp ')
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ([.,!?;:)])/g, '$1')
    .replace(/ *\n\s*/g, '\n')
    .trim();
}

/** The whole sentences in `text` from `from` on, and where they end (all of the rest, once it's done). */
export function sentences(text: string, from: number, done = false): { said: string; to: number } {
  if (done) return { said: text.slice(from), to: text.length };
  let to = from;
  for (const m of text.slice(from).matchAll(/[.!?…:]["”’)*]*\s|\n/g)) to = from + m.index + m[0].length;
  return { said: text.slice(from, to), to };
}

export class Speech {
  private queue = new Set<SpeechSynthesisUtterance>(); // (held on to: Safari can drop one that isn't, and never say it ended)
  private on = false; // reading a reply (not once it's stopped: the rest of it may still be arriving)
  private at = 0; // how far into the reply it has been given to read
  private release: (() => void) | null = null;
  private wait: ReturnType<typeof setTimeout> | undefined;
  private google: GoogleSpeech | null = null; // reading this reply, if it's to
  // changed: told when it starts or stops speaking; blocked: the phone wouldn't speak; trouble: why
  // Google's voice couldn't, and the phone's is going on instead.
  constructor(private changed: () => void, private blocked: () => void, private trouble: (why: string) => void = () => {}) {}

  get speaking(): boolean { return this.queue.size > 0 || !!this.google?.speaking; }

  /** A new reply is on its way. */
  begin(): void {
    this.stop();
    this.on = true;
    this.at = 0;
    this.google = googleOn() ? new GoogleSpeech(this.changed, (rest, why) => {
      this.google = null;
      for (const words of rest) this.phone(words);
      if (why) this.trouble(why);
    }) : null;
  }
  /** The reply so far: reads what's new, up to the end of a sentence (or all of it, once done). */
  read(text: string, done = false): void {
    if (!this.on) return;
    if (text.length < this.at) this.at = text.length; // (some taken back: a step tried again)
    const { said, to } = sentences(text, this.at, done);
    this.at = to;
    this.say(said);
  }
  /** A whole reply, from the start (from a tap). */
  replay(text: string): void {
    if (googleOn()) primeSpeech();
    this.begin();
    this.read(text, true);
  }
  stop(): void {
    this.on = false;
    this.google?.stop();
    this.google = null;
    if (!this.speaking) return;
    this.queue.clear();
    speechSynthesis.cancel();
    this.finished();
  }

  private say(text: string): void {
    const words = speakable(text);
    if (!canSpeak || !/[\p{L}\d]/u.test(words)) return;
    if (this.google) this.google.say(words);
    else this.phone(words);
  }
  private phone(words: string): void {
    const u = new SpeechSynthesisUtterance(words);
    u.lang = navigator.language || 'en-US';
    const over = () => {
      clearTimeout(late);
      if (!this.queue.delete(u)) return; // (stopped)
      if (!this.queue.size) this.finished();
      else this.changed();
    };
    let late: ReturnType<typeof setTimeout> | undefined; // (an iPhone doesn't always say it's finished)
    u.onstart = () => { clearTimeout(this.wait); late = setTimeout(over, 10000 + words.length * 120); };
    u.onend = over;
    u.onerror = over;
    if (!this.queue.size) {
      this.release ||= holdAudio('playback'); // (heard with the silent switch on, like the metronome)
      clearTimeout(this.wait);
      this.wait = setTimeout(() => { this.stop(); this.blocked(); }, START_WAIT_MS);
    }
    this.queue.add(u);
    speechSynthesis.speak(u);
    this.changed();
  }
  private finished(): void {
    clearTimeout(this.wait);
    this.release?.();
    this.release = null;
    this.changed();
  }
}
