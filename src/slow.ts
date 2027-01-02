import { acquireAudio, audioLost, onAudioReset, renewAudio, type Audio } from './audio.js';
import { holdAudio } from './audiosession.js';
import { keepAwake } from './keepawake.js';
// (By its path: the package only offers its .mjs, which not every server gives a script's type.)
import stretchUrl from '../node_modules/signalsmith-stretch/SignalsmithStretch.js?url';

// Plays a recording slower (or faster) at its own pitch, or higher or lower at its own speed, and loops parts
// of it, exact to a few thousandths of a second. The stretching is Signalsmith Stretch (Geraint Luff, MIT
// licence), in an audio worklet with all of the recording in it.

const LEAD_S = 0.1; // how long before it's heard it's set going
const EDGE_S = 0.004; // fading in and out at a cut, so it doesn't click
const CLIP_S = 1.4; // how much is heard of a bound as it's set (as played, so slowed down)
const GAP_S = 0.35; // and the silence between
const START_MS = 6000; // it should be going by then
const TIMES = 40; // how often it's repeated, until something else is done
export const PEAKS_A_SECOND = 200;
export const LONGEST_S = 15 * 60; // (all of it has to fit in memory)
const MONO_S = 6 * 60; // longer than this, it's mixed down to one channel, for the same reason

// The one that's playing, to stop it.
let playing: (() => void) | null = null;
export const stopSlow = (): void => playing?.();

// One for each context, used again by the next recording opened (they can't be got rid of).
interface Engine { node: AudioWorkletNode; started: boolean }
const engines = new WeakMap<BaseAudioContext, Promise<Engine>>();
async function makeEngine(ctx: AudioContext): Promise<Engine> {
  await ctx.audioWorklet.addModule(stretchUrl);
  const engine = { node: new AudioWorkletNode(ctx, 'signalsmith-stretch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }), started: false };
  // (Not waited for: a phone may start none of it until there's a tap to play. It keeps what it's sent till then.)
  engine.node.port.onmessage = ({ data: [what] }) => { if (what === 'ready') engine.started = true; };
  return engine;
}

interface Change { active?: boolean; input?: number; output?: number; outputTime?: number; rate?: number; semitones?: number; loopStart?: number; loopEnd?: number }

export class SlowPlayer {
  seconds = 0;
  /** How loud it is, PEAKS_A_SECOND times a second (0–1), to draw. */
  peaks: Float32Array = new Float32Array(0);
  playing = false;
  /** Which bound is being set: heard over and over, from it or up to it. */
  hearing: 'start' | 'end' | null = null;
  private audio: Audio | null = null;
  private engine: Engine | null = null;
  private gate: GainNode | null = null;
  private rate = 1;
  private pitch = 0;
  private bounds: [number, number] | null = null;
  private from = { at: 0, when: 0 }; // where in the recording it last started or changed, and when (by the context's clock)
  private clip = 0; // how long each moment repeated is
  private closed = false;
  /** It was told to play, and never started. */
  broken = false;
  private id = 0;
  private releases: (() => void)[] = []; // what playing holds
  private off: () => void;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private blob: Blob | null = null;
  private again: Promise<void> | null = null; // it's being loaded again, for a new audio context
  private next: (() => void) | null = null; // and then this
  // changed: told when it starts, stops, or comes to the end.
  constructor(private changed: () => void) {
    const off = onAudioReset(() => {
      this.engine = null;
      this.stop();
      if (!this.blob || this.closed) return;
      this.again = this.load(this.blob).then(() => this.next, () => { this.broken = true; }).then((next) => {
        this.again = this.next = null;
        next?.();
        this.changed();
      });
    });
    // (Another app took the sound while this was in the background: it's stopped, to be played again.)
    const back = () => { if (document.visibilityState === 'visible' && this.playing && audioLost()) { this.stop(); this.changed(); } };
    document.addEventListener('visibilitychange', back);
    this.off = () => { off(); document.removeEventListener('visibilitychange', back); };
  }
  /** Getting the sound going again, to play. */
  get waiting(): boolean { return !!this.next; }
  // Whether it can play now. If the sound has to be set going again first, then is done once it has.
  private ready(then: () => void): boolean {
    if (!this.playing) renewAudio();
    if (this.engine) return true;
    this.next = this.again ? then : null;
    this.changed();
    return false;
  }

  /** Throws if it can't be read, or is too long. */
  async load(blob: Blob): Promise<void> {
    if (this.closed) return;
    this.blob = blob;
    this.wake();
    const { ctx } = this.audio!;
    const sound = await new OfflineAudioContext(2, 1, ctx.sampleRate).decodeAudioData(await blob.arrayBuffer());
    if (sound.duration > LONGEST_S) throw new Error('long');
    if (!engines.has(ctx)) {
      const making = makeEngine(ctx);
      engines.set(ctx, making);
      making.catch(() => engines.delete(ctx)); // (to try again)
    }
    const engine = await engines.get(ctx)!;
    if (this.closed) return;
    const channels = (sound.duration > MONO_S ? [mixed(sound)] : Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, c) => sound.getChannelData(c))).map((c) => c.slice());
    this.seconds = sound.duration;
    this.peaks = peaksOf(channels, sound.sampleRate);
    this.gate?.disconnect();
    this.gate = this.audio!.output();
    this.engine = engine;
    engine.node.connect(this.gate);
    this.call('dropBuffers');
    this.call('setUpdateInterval', [60]); // (where it is is worked out here: see sounding)
    this.call('addBuffers', [channels], channels.map((c) => c.buffer));
  }
  /** Call from the tap that opens it, so the phone lets the sound start. */
  wake(): void { this.audio ||= acquireAudio(); }
  private call(method: string, args: unknown[] = [], transfer: Transferable[] = []): void {
    this.engine?.node.port.postMessage([this.id++, method, ...args], transfer);
  }
  private schedule(c: Change) { this.call('schedule', [c]); }
  get loaded(): boolean { return !!this.engine; }

  /** Where it's heard to be in the recording (seconds). */
  get at(): number {
    const ctx = this.audio?.ctx;
    return ctx && this.playing ? this.sounding(ctx.currentTime - (ctx.outputLatency || 0)) : this.from.at;
  }
  // Where it is at a time of the context's, by what it was told to play.
  private sounding(when: number): number {
    const t = this.from.at + Math.max(0, when - this.from.when) * this.rate, b = this.hearing ? null : this.bounds;
    if (b && t >= b[1]) return b[0] + ((t - b[0]) % (b[1] - b[0]));
    return Math.max(0, Math.min(this.seconds, t));
  }
  // Silent from now, and not stopping dead (that clicks), until something's to be heard.
  private hush() {
    const g = this.gate!.gain;
    g.cancelScheduledValues(0);
    g.setTargetAtTime(0, this.audio!.ctx.currentTime, EDGE_S);
  }
  // Heard from a moment. (It's going a little before, so the sound's all there by then.)
  private sound(when: number, at: number, loop: [number, number] | null) {
    this.schedule({ active: true, input: at - LEAD_S * this.rate, output: when - LEAD_S, outputTime: when - LEAD_S, rate: this.rate, semitones: this.pitch, loopStart: loop?.[0] ?? 0, loopEnd: loop?.[1] ?? 0 });
    const g = this.gate!.gain;
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(1, when + EDGE_S);
  }
  private begin(): number {
    clearTimeout(this.timer);
    if (!this.playing) {
      playing?.(); // (only one at a time)
      playing = () => { this.stop(); this.changed(); };
      this.releases = [holdAudio('playback'), keepAwake()]; // (heard with the silent switch on)
      this.audio!.ctx.resume().catch(() => {});
      const engine = this.engine;
      setTimeout(() => { if (engine && engine === this.engine && !engine.started) { this.broken = true; this.stop(); this.changed(); } }, START_MS);
    }
    this.playing = true;
    this.hush();
    return this.audio!.ctx.currentTime + LEAD_S + 0.03;
  }
  /** Call from a tap. Plays from a time (or where it was), round the loop if there is one. */
  play(from = this.at): void {
    if (!this.ready(() => this.play(from))) return;
    const b = this.bounds, at = b && (from < b[0] || from >= b[1] - 0.02) ? b[0] : from >= this.seconds - 0.05 ? 0 : Math.max(0, from);
    const when = this.begin();
    this.hearing = null;
    this.from = { at, when };
    this.sound(when, at, b);
    this.watch();
    this.changed();
  }
  // Without a loop, it stops at the end of the recording.
  private watch() {
    clearTimeout(this.timer);
    if (this.playing && !this.hearing && !this.bounds) this.timer = setTimeout(() => { this.stop(); this.from.at = 0; this.changed(); }, ((this.seconds - this.at) / this.rate) * 1000 + 100);
  }
  /** A bound being set: its first moments over and over, or its last. Call it again as it moves. */
  hear(edge: 'start' | 'end', [start, end]: [number, number]): void {
    if (!this.ready(() => this.hear(edge, [start, end]))) return;
    const first = this.begin(), g = this.gate!.gain;
    this.hearing = edge;
    const clip = Math.min(CLIP_S, (end - start) / this.rate), from = edge === 'start' ? start : end - clip * this.rate;
    this.from = { at: from, when: first };
    // (Each is set going in the silence before it: the worklet keeps only one thing to come.)
    const round = (i: number) => {
      if (i === TIMES) { this.stop(); this.changed(); return; }
      const on = first + i * (clip + GAP_S), off = on + clip;
      this.sound(on, from, null);
      g.setValueAtTime(1, off - EDGE_S);
      g.linearRampToValueAtTime(0, off); // (it goes on a little after, unheard, so it's all there up to then)
      this.timer = setTimeout(round, (off + 0.05 - this.audio!.ctx.currentTime) * 1000, i + 1);
    };
    round(0);
    this.clip = clip;
    this.changed();
  }
  /** Where it is in the moment being repeated, for a bound being set (null in the silence between). */
  get hearingAt(): number | null {
    if (!this.hearing || !this.audio) return null;
    const t = this.audio.ctx.currentTime - (this.audio.ctx.outputLatency || 0) - this.from.when, into = t % (this.clip + GAP_S);
    return t < 0 || into > this.clip ? null : this.from.at + into * this.rate;
  }
  stop(): void {
    this.next = null;
    clearTimeout(this.timer);
    if (!this.playing) return;
    const at = this.hearing ? this.bounds?.[0] ?? this.from.at : this.at;
    this.playing = false;
    this.hearing = null;
    this.from.at = at;
    playing = null;
    if (this.engine && this.audio) {
      this.hush();
      const off = this.audio.ctx.currentTime + 0.05;
      this.schedule({ active: false, output: off, outputTime: off });
    }
    for (const release of this.releases.splice(0)) release();
  }
  /** Goes somewhere else (playing on, if it was). */
  seek(at: number): void {
    if (this.playing) this.play(at);
    else this.from.at = Math.max(0, Math.min(this.seconds, at));
  }
  /** The part to go round, or null for all of it. Playing, it changes as it goes. */
  loop(b: [number, number] | null): void {
    const at = this.playing && !this.hearing ? this.sounding(this.audio!.ctx.currentTime) : 0;
    this.bounds = b;
    if (!this.playing || this.hearing) return;
    if (b && (at < b[0] || at >= b[1])) return this.play(b[0]);
    this.goOn(at);
  }
  /** rate: 1 is as recorded; pitch: half steps up. */
  set(rate: number, pitch: number): void {
    const at = this.playing && !this.hearing ? this.sounding(this.audio!.ctx.currentTime) : 0;
    this.rate = rate;
    this.pitch = pitch;
    if (this.playing && !this.hearing) this.goOn(at);
  }
  // On from where it is, with what's changed.
  private goOn(at: number) {
    const when = Math.max(this.audio!.ctx.currentTime, this.from.when), b = this.bounds;
    this.from = { at, when };
    this.schedule({ active: true, input: at, output: when, outputTime: when, rate: this.rate, semitones: this.pitch, loopStart: b?.[0] ?? 0, loopEnd: b?.[1] ?? 0 });
    this.watch();
  }
  close(): void {
    this.stop();
    this.off();
    this.closed = true;
    this.blob = null;
    this.call('dropBuffers');
    this.engine?.node.disconnect();
    this.engine = null;
    this.gate?.disconnect();
    this.audio?.release();
    this.audio = null;
  }
}

// Both channels as one (in the first's own memory: there's enough in use).
function mixed(sound: AudioBuffer): Float32Array {
  const out = sound.getChannelData(0);
  if (sound.numberOfChannels > 1) { const b = sound.getChannelData(1); for (let i = 0; i < out.length; i++) out[i] = (out[i] + b[i]) / 2; }
  return out;
}
/** How long a sound file is (seconds). Throws if it can't be read. (Decoded roughly: it's only to know.) */
export const lengthOf = async (blob: Blob): Promise<number> => (await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await blob.arrayBuffer())).duration;

/** The loudest of each moment of it. */
export function peaksOf(channels: Float32Array[], sampleRate: number): Float32Array {
  const each = sampleRate / PEAKS_A_SECOND, out = new Float32Array(Math.ceil((channels[0]?.length ?? 0) / each));
  for (const x of channels) for (let i = 0; i < x.length; i++) { const k = Math.floor(i / each), v = Math.abs(x[i]); if (v > out[k]) out[k] = v; }
  return out;
}
