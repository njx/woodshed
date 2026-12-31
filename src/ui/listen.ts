import { ListenError, geminiOn, heardIn, transcribe } from '../gemini.js';
import { canRecord, openMic, pickMime } from '../media.js';
import { holdAudio } from '../audiosession.js';
import { toast } from './shell.js';
import { keepTry, newTry, type MicTry } from './miclog.js';

// Listening with Gemini (see gemini.ts), for the assistant, in place of the phone's own speech recognition
// (dictation.ts, whose shape this has): it records between the two taps, then what was said comes back all
// at once. If Google can't be reached the recording's still here, to try again.

const LONGEST_MS = 5 * 60 * 1000;
const BRIEF_MS = 400; // shorter than this: a slip of the finger

export const canListen = (): boolean => geminiOn() && canRecord();

export class Listening {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private lent = false; // the mic's someone else's to close (handsfree.ts)
  private pieces: Blob[] = [];
  private release: (() => void) | null = null;
  private gen = 0; // each start; a mic that answers after a stop is let go
  private now: MicTry | null = null;
  private why: ListenError | null = null;
  private sound: Float32Array | null = null; // what couldn't be sent
  private on = false;
  private limit: ReturnType<typeof setTimeout> | undefined;
  constructor(private field: () => HTMLTextAreaElement | HTMLInputElement, private changed: (listening: boolean) => void, private heard: () => void) {}

  get listening(): boolean { return this.on; }
  get problem(): string {
    return this.why?.message ? `That didn’t get through: ${this.why.message}` : 'Didn’t hear anything — tap the mic to try again';
  }
  /** It went wrong, rather than there being nothing said. */
  get failed(): boolean { return !!this.why; }
  /** There's a recording worth sending again. */
  get canRetry(): boolean { return !!this.sound && !!this.why?.again; }

  /** mic: one that's open already, to use and leave open. */
  async start(mic?: MediaStream | null): Promise<void> {
    if (this.on) return;
    const mine = ++this.gen, t = (this.now = { ...newTry(false), by: 'Gemini' });
    this.on = true;
    this.why = this.sound = null;
    this.pieces = [];
    this.release = holdAudio('record');
    this.changed(true);
    try {
      const stream = mic ?? await openMic();
      this.lent = !!mic;
      if (mine !== this.gen) return stream.getTracks().forEach((tr) => tr.stop());
      this.stream = stream;
      const type = pickMime('audio'), recorder = (this.recorder = new MediaRecorder(stream, type ? { mimeType: type } : {}));
      recorder.ondataavailable = (e) => { if (e.data.size) this.pieces.push(e.data); };
      recorder.start();
      t.listening = Date.now() - t.at;
      this.limit = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, LONGEST_MS);
    } catch (err) {
      if (mine !== this.gen) return;
      t.error = (err as Error).name;
      this.log('error');
      this.stop();
      toast(t.error === 'NotAllowedError' ? 'The microphone isn’t allowed. Allow it, or type instead' : 'Couldn’t use the microphone — try again, or type instead');
    }
  }
  /** Lets it go, with whatever was said. */
  stop(): void {
    this.gen++;
    this.end();
    this.now = null;
    this.pieces = [];
    this.sound = null;
  }
  // The mic, let go of.
  private end(): void {
    clearTimeout(this.limit);
    const was = this.on;
    this.on = false;
    try { if (this.recorder?.state === 'recording') this.recorder.stop(); } catch { /* over already */ }
    this.recorder = null;
    if (!this.lent) this.stream?.getTracks().forEach((tr) => tr.stop());
    this.stream = null;
    this.release?.();
    this.release = null;
    if (was) this.changed(false);
  }
  private log(end: MicTry['end']): void {
    const t = this.now;
    this.now = null;
    if (t) keepTry({ ...t, end, ms: Date.now() - t.at });
  }

  /**
   * Stops, and puts what was said in the field. False if it never got to listening, or was let go of.
   * from: when they started talking (ms in), if that's known: what's before it isn't sent.
   */
  async finish(from = 0): Promise<boolean> {
    const r = this.recorder, mine = this.gen, t = this.now;
    if (!r || !t) { this.stop(); return false; }
    if (r.state === 'recording') {
      const done = new Promise((resolve) => { r.onstop = resolve; });
      r.stop();
      await done;
    }
    const recording = new Blob(this.pieces, { type: r.mimeType }), brief = Date.now() - t.at - (t.listening ?? 0) < BRIEF_MS;
    this.end();
    if (mine !== this.gen) return false;
    try {
      this.sound = brief ? null : await heardIn(recording, from - 400);
    } catch {
      this.why = new ListenError('the recording couldn’t be read');
      t.error = 'decode';
    }
    if (mine !== this.gen) return false;
    if (!this.sound) { this.log(t.error ? 'error' : 'nothing'); return true; }
    return this.send(mine);
  }
  /** The same recording, sent again. */
  async again(): Promise<boolean> {
    if (!this.sound) return false;
    this.now = { ...newTry(false), by: 'Gemini' };
    return this.send(this.gen);
  }
  private async send(mine: number): Promise<boolean> {
    const t = this.now!;
    this.why = null;
    try {
      const said = await transcribe(this.sound!);
      if (mine !== this.gen) return false;
      this.sound = null;
      t.results = said ? 1 : 0;
      this.log(said ? 'heard' : 'nothing');
      const field = this.field(), before = field.value.trimEnd();
      if (said) field.value = `${before}${before ? ' ' : ''}${said}`;
      this.heard();
    } catch (err) {
      if (mine !== this.gen) return false;
      this.why = err instanceof ListenError ? err : new ListenError('something went wrong');
      t.error = this.why.message;
      this.log('error');
    }
    return true;
  }
}
