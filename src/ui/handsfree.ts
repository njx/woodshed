import { acquireAudio, matchSampleRate, onAudioReset, type Audio } from '../audio.js';
import { openMic } from '../media.js';
import { dbOf, detectPitch, noteOf } from '../pitch.js';
import { TurnTaker } from '../turns.js';
import { keepAwake } from '../keepawake.js';

// The mic for a hands-free chat: opened once, from the tap that starts it, and kept for all of it (the
// iPhone may ask each time it's opened), but switched off except while it's listening. It tells when
// they've said something and stopped, are playing instead, or have said nothing for a while.

const EVERY_MS = 30;

export class HandsFree {
  private audio: Audio | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private buf = new Float32Array(2048);
  private timer: ReturnType<typeof setInterval> | undefined;
  private awake: (() => void) | null = null;
  private off: (() => void) | null = null;
  private turn = new TurnTaker();
  private shut = false;
  stream: MediaStream | null = null;
  constructor(private heard: (what: 'done' | 'playing' | 'idle' | 'lost') => void) {}

  /** When they started talking, in ms from when it began to listen. */
  get from(): number { return this.turn.from ?? 0; }

  /** Call from a tap. Throws if the mic can't be had. */
  async open(): Promise<void> {
    this.audio = acquireAudio('record');
    this.awake = keepAwake();
    try {
      const s = await openMic();
      if (this.shut) return s.getTracks().forEach((t) => t.stop());
      this.stream = s;
      for (const t of s.getAudioTracks()) t.addEventListener('ended', () => { if (!this.shut) this.heard('lost'); });
      matchSampleRate(s.getAudioTracks()[0]?.getSettings?.().sampleRate);
      this.off = onAudioReset(() => this.wire());
      this.wire();
      this.mic(false);
    } catch (err) {
      this.close();
      throw err;
    }
  }
  private wire() {
    this.source?.disconnect();
    const { ctx } = this.audio!;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = this.buf.length;
    this.source = ctx.createMediaStreamSource(this.stream!);
    this.source.connect(this.analyser);
  }
  /** Switched on (before it's recorded from), or off. */
  mic(on: boolean): void {
    if (!on) clearInterval(this.timer);
    this.stream?.getAudioTracks().forEach((t) => { t.enabled = on; });
  }
  /** Listens for one thing said, with a quiet beep to say so. */
  listen(): void {
    clearInterval(this.timer);
    this.turn = new TurnTaker();
    this.beep();
    const { audio } = this;
    this.timer = setInterval(() => {
      if (!this.analyser || !audio) return;
      this.analyser.getFloatTimeDomainData(this.buf);
      const p = detectPitch(this.buf, audio.ctx.sampleRate);
      const what = this.turn.add(performance.now(), dbOf(Math.sqrt(this.buf.reduce((a, x) => a + x * x, 0) / this.buf.length)), p && p.clarity > 0.9 ? noteOf(p.hz).midi : null);
      if (what === 'done' || what === 'playing' || what === 'idle') { clearInterval(this.timer); this.heard(what); }
    }, EVERY_MS);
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
    clearInterval(this.timer);
    this.off?.();
    this.source?.disconnect();
    this.source = this.analyser = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.audio?.release();
    this.audio = null;
    this.awake?.();
    this.awake = null;
  }
}
