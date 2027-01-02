import { acquireAudio, matchSampleRate, onAudioReset, type Audio } from '../audio.js';
import { openMic } from '../media.js';
import { dbOf, detectPitch, noteOf } from '../pitch.js';
import { TurnTaker } from '../turns.js';
import { within } from '../util.js';
import micUrl from '../mic.worklet.js?url&no-inline';

// The mic for a hands-free chat: opened once, from the tap that starts it, and kept open for all of it (the
// iPhone may ask each time it's opened). What it hears is only kept while it's listening. It tells when
// they've said something and stopped, are playing instead, or have said nothing for a while.
//
// Both what's sent and when they're done come from the same sound, as it arrives. (Recorded apart, with the
// mic switched off and on between turns, an iPhone sometimes gave a recording that couldn't be read; and with
// the app's audio asleep it heard silence, and gave up on someone who was still talking.) If none
// arrives, the mic's opened again; if that doesn't help, it says so.

const DEAF_MS = 3000; // no sound arriving for this long
const LOOK_MS = 500;

export type Heard = 'done' | 'playing' | 'idle' | 'lost';

const ready = new WeakMap<BaseAudioContext, Promise<void>>(); // contexts with the worklet in

export class HandsFree {
  private audio: Audio | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private tap: AudioWorkletNode | null = null;
  private stream: MediaStream | null = null;
  private off: (() => void) | null = null;
  private turn = new TurnTaker();
  private pieces: Float32Array[] = [];
  private rate = 48000; // of those pieces
  private listening = false;
  private time = 0; // how much it's heard, this turn (ms)
  private last = 0; // when sound last arrived
  private alive = false; // the mic's given some, since it was opened
  private reopened = false; // tried already, and nothing has come since
  private timer: ReturnType<typeof setInterval> | undefined;
  private shut = false;
  constructor(private heard: (what: Heard) => void) {}

  /** Call from a tap. Throws if the mic can't be had. */
  async open(): Promise<void> {
    this.audio = acquireAudio('record');
    try {
      this.off = onAudioReset(() => { this.wire().catch(() => {}); });
      await this.openMic();
      this.timer = setInterval(() => this.look(), LOOK_MS);
    } catch (err) {
      this.close();
      throw err;
    }
  }
  private async openMic() {
    const s = await openMic();
    if (this.shut) return s.getTracks().forEach((t) => t.stop());
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = s;
    this.alive = false;
    matchSampleRate(s.getAudioTracks()[0]?.getSettings?.().sampleRate);
    await this.wire();
  }
  private async wire() {
    const { ctx } = this.audio!;
    if (!ready.has(ctx)) ready.set(ctx, ctx.audioWorklet.addModule(micUrl));
    try { await within(8000, ready.get(ctx)!); } catch (err) { ready.delete(ctx); throw err; }
    if (this.shut || ctx !== this.audio?.ctx || !this.stream) return;
    this.unwire();
    const source = (this.source = ctx.createMediaStreamSource(this.stream));
    const tap = (this.tap = new AudioWorkletNode(ctx, 'woodshed-mic', { numberOfInputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' }));
    tap.port.onmessage = ({ data }) => { if (tap === this.tap) this.take(data, ctx.sampleRate); };
    source.connect(tap);
    tap.connect(ctx.destination); // (silent, but a phone may not run what doesn't lead to the speakers)
    this.last = performance.now();
  }
  private unwire() {
    this.source?.disconnect();
    this.tap?.port.postMessage('stop');
    this.tap?.disconnect();
    this.source = this.tap = null;
  }

  /** Listens for one thing said, with a quiet beep to say so. */
  listen(): void {
    this.pieces = [];
    this.time = 0;
    this.turn = new TurnTaker(this.turn.quiet);
    this.last = performance.now();
    this.listening = true;
    this.beep();
  }
  /** What's been heard since it began to listen (from just before they talked, if they have), and no more. */
  finish(): { sound: Float32Array; rate: number } {
    this.listening = false;
    const all = new Float32Array(this.pieces.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of this.pieces) { all.set(p, at); at += p.length; }
    this.pieces = [];
    return { sound: all.subarray(Math.max(0, Math.round((((this.turn.from ?? 0) - 400) / 1000) * this.rate))), rate: this.rate };
  }

  private take(x: Float32Array, rate: number) {
    const loud = Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
    // (A mic that isn't working can give nothing but zeros; one that is may too, between sounds.)
    if (loud) this.alive = true;
    if (!this.alive) return;
    this.last = performance.now();
    this.reopened = false;
    if (!this.listening) return;
    if (rate !== this.rate) { this.pieces = []; this.rate = rate; } // (the mic's changed: nothing before it can be joined on)
    this.pieces.push(x);
    this.time += (x.length / rate) * 1000;
    const p = detectPitch(x, rate);
    const what = this.turn.add(this.time, Math.max(-100, dbOf(loud)), p && p.clarity > 0.9 ? noteOf(p.hz).midi : null);
    if (what === 'done' || what === 'playing' || what === 'idle') this.tell(what);
  }
  private tell(what: Heard) {
    if (what !== 'done') this.listening = false; // (or finish() ends it)
    this.heard(what);
  }
  // Whether sound's still arriving. If not, what's been said already is sent; or the mic's opened again.
  private look() {
    if (!this.listening || !this.audio) return;
    const { ctx } = this.audio;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    if (performance.now() - this.last < DEAF_MS) return;
    if (this.turn.from != null) return this.tell('done');
    if (this.reopened) return this.tell('lost');
    this.reopened = true;
    this.last = performance.now();
    this.openMic().catch(() => { if (!this.shut && this.listening) this.tell('lost'); });
  }
  private beep() {
    const { ctx } = this.audio!, out = this.audio!.output(), osc = ctx.createOscillator(), now = ctx.currentTime;
    osc.frequency.value = 880;
    out.gain.setValueAtTime(0, now);
    out.gain.linearRampToValueAtTime(0.06, now + 0.01);
    out.gain.exponentialRampToValueAtTime(0.0005, now + 0.14);
    osc.connect(out);
    osc.start(now);
    osc.stop(now + 0.15);
    osc.onended = () => out.disconnect();
  }
  close(): void {
    this.shut = true;
    this.listening = false;
    clearInterval(this.timer);
    this.off?.();
    this.unwire();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.audio?.release();
    this.audio = null;
  }
}
