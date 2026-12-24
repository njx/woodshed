import { toast } from './shell.js';

// Dictation into a text field, where the browser has speech recognition: the note editor's and the
// assistant's mic buttons. What's said is added to the end of what's there: a phrase at a time, or
// word by word as it's heard (live, for the assistant, where a second tap sends it: see finish).
// (On iPhone the first use asks for speech recognition permission, and that can leave it stuck,
// never starting: see the watchdog below. Stopping aborts rather than asking it to finish, which
// a stuck one never does.)

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
export const canDictate = !!Recognition;
const START_WAIT_MS = 6000;
const FINISH_WAIT_MS = 1500; // for the last words, once asked to finish

export class Dictation {
  private rec: SpeechRecognition | null = null;
  private started = false; // it's listening (not still waiting to)
  private ended: (() => void) | null = null; // finish(), waiting for it to end
  // field: where the words go; changed: told when it starts or stops listening; heard: after
  // words are added (e.g. to grow the field).
  constructor(private field: () => HTMLTextAreaElement | HTMLInputElement, private changed: (listening: boolean) => void, private heard: () => void = () => {}, private live = false) {}

  get listening(): boolean { return !!this.rec; }
  toggle(): void {
    if (this.rec) this.stop();
    else this.start();
  }
  stop(): void {
    const r0 = this.rec;
    this.rec = null;
    try { r0?.abort(); } catch { /* already over */ }
    this.changed(false);
    this.ended?.();
    this.ended = null;
  }
  // Stops, once the last words are in. False if it never got to listening (there's nothing to wait for).
  async finish(): Promise<boolean> {
    const rec = this.rec;
    if (!rec) return false;
    if (!this.started) { this.stop(); return false; }
    const over = new Promise<void>((resolve) => { this.ended = resolve; });
    const wait = setTimeout(() => { if (this.rec === rec) this.stop(); }, FINISH_WAIT_MS);
    try { rec.stop(); } catch { this.stop(); }
    await over;
    clearTimeout(wait);
    return true;
  }
  start(): void {
    if (!Recognition || this.rec) return;
    const rec = (this.rec = new Recognition());
    rec.continuous = true;
    rec.interimResults = this.live;
    rec.lang = navigator.language || 'en-US';
    const before = this.live ? this.field().value.trimEnd() : '';
    rec.onresult = (ev) => {
      if (this.rec !== rec) return; // (stopped)
      if (this.live) {
        // Everything heard so far, as it now stands (words change as more is heard).
        const said = [...ev.results].map((r) => r[0].transcript.trim()).filter(Boolean).join(' ');
        if (said) this.field().value = `${before}${before ? ' ' : ''}${said}`;
        return this.heard();
      }
      const said = [...ev.results].slice(ev.resultIndex).filter((r) => r.isFinal).map((r) => r[0].transcript.trim()).join(' ');
      if (!said) return;
      const field = this.field();
      field.value = `${field.value.trimEnd()}${field.value.trim() ? ' ' : ''}${said}`;
      this.heard();
    };
    rec.onerror = (ev) => {
      if (this.rec !== rec) return;
      this.stop();
      if (ev.error === 'no-speech') toast('Didn’t hear anything');
      else if (ev.error !== 'aborted') toast('Dictation isn’t available — try the mic on your keyboard');
    };
    rec.onend = () => { if (this.rec === rec) this.stop(); };
    // If it hasn't started listening in a while (e.g. stuck after a permission prompt), give up
    // rather than leave it waiting: it usually works the next time.
    this.started = false;
    rec.onaudiostart = rec.onstart = () => { if (this.rec === rec) this.started = true; };
    setTimeout(() => {
      if (this.rec !== rec || this.started) return;
      this.stop();
      toast('Dictation didn’t start — try again, or use the mic on your keyboard');
    }, START_WAIT_MS);
    try {
      rec.start();
      this.changed(true);
    } catch {
      this.stop();
    }
  }
}
