import { store } from '../store.js';
import { SlowPlayer, lengthOf, LONGEST_S, PEAKS_A_SECOND } from '../slow.js';
import { barAt, bounds, countFrom, firstGrid, guessBars, leadTime, loopAt, nudge, placeOf, recount, sizes, tappedGrid, timeOf } from '../loops.js';
import { formBars } from '../chords.js';
import { chartFor } from '../charts.js';
import { mediaGet } from '../db.js';
import { saveClip, whileSaving } from '../media.js';
import { itemById } from '../practice.js';
import { dateStr } from '../dates.js';
import { uid } from '../util.js';
import { metronome } from '../metronome.js';
import { stopPlayback } from './notation.js';
import * as cmd from '../commands/index.js';
import { ICON, closeSheet, openMenu, perform, render, toast } from './shell.js';
import { customElement, property, state } from 'lit/decorators.js';
import { View, html, nothing, live, raw, openSheetView, segButtons, stepperButtons } from './lit.js';
import type { Clip, Grid, Id, Item, Loop, Track } from '../types.js';

// Slowing down a recording and looping parts of it, to learn it by ear. Tap along with its bars, or mark one loop
// (a chorus, say), and the loops after follow from it (see loops.ts), whole choruses or four bars, two or one,
// each with the bar before to lead in if it's wanted. Or mark separate loops by hand, without bars. Any bound can
// be set by ear, a nudge at a time, hearing just that moment over and over (see slow.ts).

const clock = (s: number, tenths = false) => `${Math.floor(s / 60)}:${(tenths ? (Math.floor((s % 60) * 10) / 10).toFixed(1) : String(Math.floor(s % 60))).padStart(tenths ? 4 : 2, '0')}`;
const trackOf = (id: Id): Track | undefined => store.state.tracks.find((t) => t.id === id);
const itemOf = (t: Track): Item | undefined => (t.itemId ? itemById(t.itemId) : undefined);
const formOf = (t: Item | undefined): number => { const c = chartFor(t); return (c && formBars(c).length) || 32; };

// Where its loop is, in words.
const whereIs = (t: Track): string => (t.spot != null ? `Loop ${t.spot + 1} of ${t.spots.length}` : t.grid && t.loop ? placeOf(t.grid, t.loop) : '');
const HAND_LEAD_S = 2; // the lead-in to a loop with no bars

/** Opens one. back: when it's closed. */
export function openSlow(id: Id, back?: () => void): void {
  const el = document.createElement('ws-slow') as SlowSheet;
  el.trackId = id;
  openSheetView(el, () => { el.closed(); render(); back?.(); });
}
/** For a take: the one there is for it, or a new one. */
export function openSlowClip(clip: Clip, name: string, itemId: Id | null, back?: () => void): void {
  const there = store.state.tracks.find((t) => t.clip.id === clip.id);
  const track: Track = there ?? { id: uid(), name, itemId, clip, added: dateStr(), rate: 1, pitch: 0, grid: null, loop: null, lead: false, spots: [], spot: null };
  if (!there) cmd.exec(cmd.addTrack, { track });
  openSlow(track.id, back);
}

// In a tune's or an exercise's details: its recordings to slow down, and adding one.
@customElement('ws-tracks')
export class Tracks extends View {
  @property({ attribute: false }) item!: Item;
  @property({ attribute: false }) open!: (id: Id) => void;
  @state() adding = false;
  render() {
    const tracks = store.state.tracks.filter((t) => t.itemId === this.item.id);
    return html`
      <div class="field-label row-label"><span>Slow down</span>
        <label class="link-btn file-btn">${raw(ICON.plus)}${this.adding ? 'Adding…' : 'Add a recording'}<input type="file" id="track-file" accept="audio/*,video/mp4,video/quicktime,.mp3,.m4a,.wav,.flac,.aif,.aiff" ?disabled=${this.adding} @change=${(e: Event) => this.add(e.target as HTMLInputElement)}></label></div>
      ${tracks.length ? html`<ul class="recordings tracks">${tracks.map((t) => html`<li>
        <button class="track-open" data-track=${t.id} @click=${() => this.open(t.id)}>
          <span class="rec-play">${raw(ICON.play)}</span>
          <span class="rec-text"><b>${t.name}</b><small>${[clock(t.clip.ms / 1000), `${Math.round(t.rate * 100)}%`, whereIs(t) || 'No loops yet'].join(' · ')}</small></span>
        </button></li>`)}</ul>` : html`<p class="fine">An audio file to learn from: slow it down, and loop a chorus, or a few bars of one.</p>`}`;
  }
  async add(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.adding) return;
    this.adding = true;
    try {
      const seconds = await lengthOf(file);
      if (seconds > LONGEST_S) return toast(`That’s longer than ${LONGEST_S / 60} minutes — cut it down first`);
      const track = await whileSaving(async () => {
        const clip = await saveClip(file, 'audio', seconds * 1000);
        const t: Track = { id: uid(), name: file.name.replace(/\.\w+$/, '').trim() || this.item.name, itemId: this.item.id, clip, added: dateStr(), rate: 1, pitch: 0, grid: null, loop: null, lead: false, spots: [], spot: null };
        perform(cmd.addTrack, { track: t });
        return t;
      });
      this.open(track.id);
    } catch (err) {
      toast((err as Error)?.name === 'QuotaExceededError' ? 'There isn’t room for it on this device' : 'Couldn’t read that file. Songs bought or streamed with copy protection can’t be opened');
    } finally {
      this.adding = false;
    }
  }
}

const NUDGES = [[-0.05, '‹‹', 'Earlier, a lot'], [-0.01, '‹', 'Earlier, a little'], [0.01, '›', 'Later, a little'], [0.05, '››', 'Later, a lot']] as const;
const HOLD_MS = 350, AGAIN_MS = 80;

@customElement('ws-slow')
export class SlowSheet extends View {
  trackId: Id = '';
  @state() loading = true;
  @state() problem = '';
  @state() edge: 'start' | 'end' | null = null; // the bound being set
  @state() rest = true; // moving it moves everything after (see startEdge)
  @state() looping = true;
  @state() marked: number | null = null; // the first loop's start, before there's its end
  @state() marking = false; // another loop by hand is being marked
  @state() byHand = false; // loops without bars
  @state() tapping = true; // the bars are set by tapping along (or else by marking a loop)
  @state() taps: number[] = [];
  @state() fresh: 'loop' | 'chorus' | null = null; // what's still to be said: how many bars the loop just marked is, or a chorus
  @state() tuning = false; // the pitch is shown
  private player = new SlowPlayer(() => { if (this.player.broken) this.problem = 'This device couldn’t play it slowed down. Updating it may help.'; this.requestUpdate(); });
  private raf = 0;
  private drag: 'start' | 'end' | null = null;
  private holding: ReturnType<typeof setTimeout> | undefined;

  get track(): Track { return trackOf(this.trackId)!; }
  connectedCallback() {
    super.connectedCallback();
    this.byHand = this.track.spot != null;
    this.player.wake();
    this.load();
    const draw = () => { this.raf = requestAnimationFrame(draw); this.draw(); };
    this.raf = requestAnimationFrame(draw);
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    cancelAnimationFrame(this.raf);
  }
  closed() {
    clearTimeout(this.holding);
    this.player.close();
  }
  private async load() {
    try {
      const blob = await mediaGet(this.track.clip.id);
      if (!blob) { this.problem = 'This recording isn’t on this device (a backup has recordings only if it’s exported with them).'; return; }
      await this.player.load(blob);
      this.player.set(this.track.rate, this.track.pitch);
      this.follow();
      this.player.seek(this.round?.[0] ?? 0);
    } catch {
      this.problem = 'Couldn’t open this recording.';
    } finally {
      this.loading = false;
    }
  }
  private get bounds(): [number, number] | null {
    const { grid, loop, spots, spot } = this.track;
    if (this.byHand) return this.marking || spot == null ? null : spots[spot];
    return grid && loop ? bounds(grid, loop) : null;
  }
  // What's played each time round: the loop, with the bar before it if that's wanted.
  private get round(): [number, number] | null {
    const b = this.bounds, { grid, loop, lead } = this.track;
    if (!b || !lead) return b;
    return [this.byHand ? Math.max(0, b[0] - HAND_LEAD_S) : leadTime(grid!, loop!), b[1]];
  }
  // The player goes round the loop as it now is.
  private follow() { this.player.loop(this.looping ? this.round : null); }
  private change(a: Omit<Parameters<typeof cmd.updateTrack.run>[0], 'track'>) {
    cmd.exec(cmd.updateTrack, { track: this.trackId, ...a });
    this.requestUpdate();
  }

  // ---------- Playing ----------
  toggle() {
    if ((this.player.playing || this.player.waiting) && !this.edge) return this.player.stop(), this.requestUpdate();
    metronome.stop();
    stopPlayback();
    this.edge = null;
    this.follow();
    this.player.play();
  }
  /** Back to the start of the loop (or its lead-in), or of the recording: playing on, if it was. */
  again() {
    if (this.edge) return this.toggle(); // (done setting it: round the whole loop, from its start)
    this.player.seek((this.looping && this.round?.[0]) || 0);
  }
  speed(rate: number) { this.change({ rate }); this.player.set(this.track.rate, this.track.pitch); if (this.edge) this.hear(); }
  pitch(pitch: number) { this.change({ pitch }); this.player.set(this.track.rate, this.track.pitch); if (this.edge) this.hear(); }

  // ---------- Loops ----------
  private go(to: { loop: Loop } | { spot: number; spots?: [number, number][] }) {
    this.change(to);
    this.looping = true;
    this.fresh = null;
    if (this.edge) { this.player.loop(this.round); this.startEdge(this.edge); return; }
    this.follow();
    if (!this.player.playing) this.player.seek(this.round![0]);
  }
  /** The next loop along, or the one before. By hand, after the last one a new one follows on from it, as long. */
  step(by: 1 | -1) {
    const { grid, loop, spots, spot } = this.track;
    if (this.byHand) {
      if (spot == null) return;
      if (spots[spot + by]) return this.go({ spot: spot + by });
      if (by < 0) return toast('That’s the first of them');
      const [start, end] = spots[spot], next: [number, number] = [end, Math.min(this.player.seconds, 2 * end - start)];
      if (next[1] - next[0] < 0.3) return toast('That’s the end of the recording');
      return this.go({ spots: [...spots, next], spot: spot + 1 });
    }
    if (!grid || !loop) return;
    const size = this.size, bar = by > 0 ? loop.from + loop.bars : loop.from - 1, to = loopAt(grid, bar, size), [start, end] = bounds(grid, to);
    if (end <= 0.05 || start >= this.player.seconds - 0.05) return toast(by > 0 ? 'That’s the end of the recording' : 'That’s the start of the recording');
    this.go({ loop: to });
  }
  // The size picked: a loop cut short by the end of its chorus is still one of them.
  private get size(): number {
    const { grid, loop } = this.track;
    return sizes(grid!.chorus).find((n) => { const l = loopAt(grid!, loop!.from, n); return l.from === loop!.from && l.bars === loop!.bars; }) ?? loop!.bars;
  }
  /** A loop of another size: the one where it's playing (or at the start of this one). */
  divide(size: number) {
    const { grid, loop } = this.track, b = this.bounds!, at = this.player.at;
    const bar = this.player.playing && !this.edge && at >= b[0] && at < b[1] ? barAt(grid!, at) : loop!.from;
    this.go({ loop: loopAt(grid!, bar, size) });
  }
  setLooping(on: boolean) { this.looping = on; this.edge = null; this.follow(); if (on && !this.player.playing) this.player.seek(this.round![0]); }
  setLead(lead: boolean) { this.change({ lead }); if (!this.edge) this.follow(); }

  // The first one, marked as it's heard.
  markStart() { this.marked = this.player.at; }
  markEnd() {
    const start = this.marked!, end = this.player.at;
    if (end - start < 0.3) return toast('That’s too short: let it play on to the end of the loop');
    this.marked = null;
    this.looping = true;
    if (this.byHand) {
      const spots = [...this.track.spots, [start, end] as [number, number]].sort((a, b) => a[0] - b[0]);
      this.marking = false;
      this.change({ spots, spot: spots.findIndex((s) => s[0] === start && s[1] === end) });
      this.follow();
      return this.player.play(this.round![0]);
    }
    const form = formOf(itemOf(this.track)), bars = guessBars(end - start, form);
    this.change({ grid: firstGrid(start, end, bars, Math.max(form, bars)), loop: { from: 0, bars } });
    this.fresh = 'loop';
    this.follow();
    this.player.play(this.round![0]);
  }
  // Or the bars, by tapping on the 1 of each.
  tap() {
    const at = this.player.at, last = this.taps.at(-1);
    this.taps = last != null && at > last && at - last < 12 ? [...this.taps, at] : [at]; // (gone somewhere else: start again)
  }
  tapped() {
    const grid = tappedGrid(this.taps, formOf(itemOf(this.track)));
    this.taps = [];
    if (!grid) return toast('Those were too uneven: try again');
    this.change({ grid, loop: loopAt(grid, 0, 4) });
    this.fresh = 'chorus';
    this.looping = true;
    this.follow();
    this.player.play(this.round![0]);
  }
  /** By the bars, or loops marked by hand (to begin with, the one that's there). */
  mode(byHand: boolean) {
    if (byHand === this.byHand) return;
    const { spots } = this.track, b = this.bounds;
    this.edge = null; this.fresh = null; this.marked = null; this.taps = []; this.marking = false;
    this.byHand = byHand;
    this.looping = true;
    if (!byHand) this.change({ spot: null });
    else if (spots.length) this.change({ spot: 0 });
    else if (b) this.change({ spots: [b], spot: 0 });
    this.follow();
    if (!this.player.playing && this.round) this.player.seek(this.round[0]);
  }
  another() { this.edge = null; this.marking = true; this.marked = null; this.follow(); }
  private removeSpot() {
    const { spot } = this.track, spots = this.track.spots.filter((_, i) => i !== spot);
    this.edge = null;
    this.change({ spots, spot: spots.length ? Math.min(spot!, spots.length - 1) : null });
    this.follow();
  }
  count(bars: number) {
    const { grid, loop } = this.track, to = recount(grid!, loop!, bars);
    this.change(to);
  }
  chorus(bars: number) {
    const { grid, loop } = this.track, next = { ...grid!, chorus: bars };
    this.change({ grid: next, loop: loopAt(next, loop!.from, loop!.bars) });
    this.follow();
  }

  // ---------- Setting a bound by ear ----------
  setEdge(edge: 'start' | 'end') {
    if (this.edge === edge) return this.toggle(); // (done: round the whole loop)
    metronome.stop();
    stopPlayback();
    this.looping = true;
    this.edge = edge;
    this.player.loop(this.round);
    this.startEdge(edge);
  }
  // To begin with, moving it pushes what's after it if none of that has been set yet; if some has (the end
  // of the chorus it's in, say), that stays.
  private startEdge(edge: 'start' | 'end') {
    const { grid, loop } = this.track, bar = edge === 'start' ? loop?.from ?? 0 : (loop?.from ?? 0) + (loop?.bars ?? 0);
    this.rest = !this.byHand && !grid!.marks.some((m) => m.bar > bar);
    this.hear();
  }
  private hear() { if (this.edge) this.player.hear(this.edge, this.bounds!); }
  private move(by: number) {
    const { grid, loop, spots, spot } = this.track;
    if (this.byHand) {
      const [start, end] = spots[spot!], to: [number, number] = this.edge === 'start' ? [Math.max(0, Math.min(end - 0.1, start + by)), end] : [start, Math.min(this.player.seconds, Math.max(start + 0.1, end + by))];
      this.change({ spots: spots.map((s, i) => (i === spot ? to : s)) });
    } else this.change({ grid: nudge(grid!, loop!, this.edge!, by, this.rest) });
    this.player.loop(this.round);
  }
  // Each press starts it again from the bound; held, it keeps moving, and is heard now and then on the way.
  press(e: PointerEvent, by: number) {
    e.preventDefault();
    clearTimeout(this.holding);
    this.move(by);
    this.hear();
    let n = 0;
    const again = () => { this.move(by); if (++n % 6 === 0) this.hear(); this.holding = setTimeout(again, AGAIN_MS); };
    this.holding = setTimeout(again, HOLD_MS);
    const up = () => { clearTimeout(this.holding); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (n) this.hear(); };
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  // ---------- The pictures ----------
  // What the close-up shows: the loop with a little either side, or the last few seconds and the next.
  private get span(): [number, number] {
    const b = this.looping || this.edge ? this.bounds : null, all = this.player.seconds;
    if (b) { const more = (b[1] - b[0]) * 0.15; return [Math.min(b[0] - more, this.round![0]), b[1] + more]; }
    const from = Math.max(0, Math.min(all - 12, this.player.at - 4));
    return [from, from + 12];
  }
  private draw() {
    const wide = this.querySelector<HTMLCanvasElement>('#s-all'), near = this.querySelector<HTMLCanvasElement>('#s-near');
    if (!wide || !near || !this.player.loaded) return;
    this.wave(wide, [0, this.player.seconds], false);
    this.wave(near, this.dragSpan ?? this.span, true);
    const at = this.querySelector('#s-at');
    if (at) at.textContent = `${clock(this.player.at, true)} / ${clock(this.player.seconds)}`;
  }
  private wave(canvas: HTMLCanvasElement, [from, to]: [number, number], close: boolean) {
    const g = canvas.getContext('2d')!, dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const css = getComputedStyle(canvas), color = (n: string) => css.getPropertyValue(n), x = (t: number) => ((t - from) / (to - from)) * w;
    const { grid, loop } = this.track, b = this.bounds, { peaks } = this.player;
    if (b && (this.looping || this.edge)) {
      g.fillStyle = color('--accent-soft');
      g.fillRect(x(b[0]), 0, x(b[1]) - x(b[0]), h);
      g.globalAlpha = 0.45; // (the lead-in, and by hand, the other loops)
      g.fillRect(x(this.round![0]), 0, x(b[0]) - x(this.round![0]), h);
      if (this.byHand) for (const s of this.track.spots) if (s[0] !== b[0]) g.fillRect(x(s[0]), 0, x(s[1]) - x(s[0]), h);
      g.globalAlpha = 1;
    }
    g.fillStyle = color('--ink-3');
    for (let px = 0; px < w; px += 2) {
      const a = Math.floor((from + (px / w) * (to - from)) * PEAKS_A_SECOND), z = Math.max(a + 1, Math.floor((from + ((px + 2) / w) * (to - from)) * PEAKS_A_SECOND));
      let v = 0;
      for (let i = Math.max(0, a); i < z && i < peaks.length; i++) if (peaks[i] > v) v = peaks[i];
      const tall = Math.max(1, v * (h - 8));
      if (a < peaks.length && z > 0) g.fillRect(px, (h - tall) / 2, 1.4, tall);
    }
    if (grid && loop && !this.byHand) {
      // Bar lines close up; in the whole of it, choruses.
      const each = close ? 1 : grid.chorus;
      for (let bar = Math.ceil(barAt(grid, Math.max(0, from)) / each) * each, n = 0; n < 400; bar += each, n++) {
        const t = timeOf(grid, bar);
        if (t > Math.min(to, this.player.seconds)) break;
        if (t < from) continue;
        g.fillStyle = color('--line-2');
        g.fillRect(x(t) - 0.5, 0, 1, h);
      }
    }
    if (close && b && (this.looping || this.edge)) {
      for (const [edge, t] of [['start', b[0]], ['end', b[1]]] as const) {
        g.fillStyle = color(this.edge === edge ? '--danger' : '--accent');
        g.fillRect(x(t) - 1.5, 0, 3, h);
        g.beginPath(); g.arc(x(t), edge === 'start' ? 7 : h - 7, 6, 0, 7); g.fill();
      }
    }
    if (this.marked != null) { g.fillStyle = color('--accent'); g.fillRect(x(this.marked) - 1, 0, 2, h); }
    g.fillStyle = color('--ink');
    const at = this.edge ? this.player.hearingAt : this.player.at;
    if (at != null) g.fillRect(x(at) - 1, 0, 2, h);
  }
  private dragSpan: [number, number] | null = null; // the close-up stays put while a bound's dragged
  // A tap goes there; a bound can be dragged, for when it's a long way out.
  down(e: PointerEvent, close: boolean) {
    const canvas = e.currentTarget as HTMLCanvasElement, box = canvas.getBoundingClientRect(), [from, to] = close ? this.span : [0, this.player.seconds];
    const time = (ev: PointerEvent) => from + ((ev.clientX - box.left) / box.width) * (to - from), t = time(e), b = this.bounds;
    if (!this.player.loaded) return;
    const near = (x: number) => Math.abs(((x - t) / (to - from)) * box.width) < 20;
    const edge = close && b && (this.looping || this.edge) ? (near(b[0]) ? 'start' : near(b[1]) ? 'end' : null) : null;
    if (!edge) { this.edge = null; this.follow(); this.player.seek(t); this.requestUpdate(); return; }
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    if (this.edge !== edge) { this.edge = edge; this.player.stop(); this.player.loop(this.round); this.startEdge(edge); }
    this.drag = edge;
    this.dragSpan = [from, to];
    canvas.onpointermove = (ev) => { this.move(time(ev) - this.bounds![this.drag === 'start' ? 0 : 1]); };
    canvas.onpointerup = canvas.onpointercancel = () => { canvas.onpointermove = canvas.onpointerup = canvas.onpointercancel = null; this.drag = this.dragSpan = null; this.hear(); };
  }

  // ---------- The rest ----------
  private menu(anchor: HTMLElement) {
    openMenu(anchor, [
      this.byHand && this.bounds && { label: 'Take out this loop', fn: () => this.removeSpot() },
      !this.byHand && this.track.grid && { label: 'Bars in a chorus…', fn: () => { this.fresh = 'chorus'; } },
      !this.byHand && this.track.grid && this.track.loop!.from !== 0 && { label: 'Count choruses from here', fn: () => { const { grid, loop } = this.track; this.change({ grid: countFrom(grid!, loop!.from), loop: { from: 0, bars: loop!.bars } }); } },
      !this.byHand && this.track.grid && { label: 'Set the bars again', fn: () => { this.edge = null; this.fresh = null; this.tapping = true; this.change({ grid: null, loop: null }); this.follow(); } },
      { label: 'Remove this recording', danger: true, fn: () => { closeSheet(); perform(cmd.removeTrack, { track: this.trackId }); } },
    ]);
  }
  render() {
    const t = this.track, item = itemOf(t), waiting = this.player.waiting, playing = (this.player.playing || waiting) && !this.edge;
    return html`<div class="slow">
      <div class="row-label"><p class="eyebrow">Slow down${item ? ` · ${item.name}` : ''}</p><button class="icon-btn small" id="s-menu" aria-label="More" @click=${(e: Event) => this.menu(e.currentTarget as HTMLElement)}>⋯</button></div>
      <input class="title-input" id="s-name" aria-label="Name" enterkeyhint="done" .value=${live(t.name)} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }}
        @change=${(e: Event) => { const name = (e.target as HTMLInputElement).value.trim(); if (name) cmd.exec(cmd.updateTrack, { track: this.trackId, name }); this.requestUpdate(); }}>
      ${this.problem ? html`<p class="fine" id="s-problem">${this.problem}</p>` : html`
      <div class="s-top">
      <canvas id="s-all" aria-label="All of the recording: tap to go there" @pointerdown=${(e: PointerEvent) => this.down(e, false)}></canvas>
      <canvas id="s-near" aria-label="The loop, close up: tap to go there, or drag its start or end" @pointerdown=${(e: PointerEvent) => this.down(e, true)}></canvas>
      <p class="s-where"><b id="s-place">${this.loading ? 'Opening…' : this.bounds && this.looping ? whereIs(t) : this.bounds ? 'All of it' : ''}</b><span id="s-at"></span></p>
      <div class="s-transport">
        <button class="icon-btn" id="s-back" aria-label="The loop before" ?disabled=${!this.bounds || !this.looping} @click=${() => this.step(-1)}>⟨</button>
        <button class="icon-btn" id="s-top" aria-label=${this.bounds && this.looping ? 'Back to the start of the loop' : 'Back to the beginning'} ?disabled=${this.loading} @click=${() => this.again()}>${raw(ICON.top)}</button>
        <button class="primary-btn" id="s-play" ?disabled=${this.loading} @click=${() => this.toggle()}>${raw(playing ? ICON.stop : ICON.play)}<span>${waiting ? 'One moment…' : playing ? 'Stop' : 'Play'}</span></button>
        <button class="icon-btn" id="s-next" aria-label="The next loop" ?disabled=${!this.bounds || !this.looping} @click=${() => this.step(1)}>⟩</button>
      </div>
      </div>
      <div class="s-speed" id="s-speed"><b>Speed</b><button aria-label="Slower" @click=${() => this.speed(t.rate - 0.05)}>−</button>
        <input type="range" id="s-rate" aria-label="Speed" min="25" max="150" step="5" .value=${live(String(Math.round(t.rate * 100)))} @input=${(e: Event) => this.speed(Number((e.target as HTMLInputElement).value) / 100)}>
        <button aria-label="Faster" @click=${() => this.speed(t.rate + 0.05)}>+</button><output>${Math.round(t.rate * 100)}%</output></div>
      ${this.loading ? nothing : html`<div class="seg" id="s-mode">${segButtons([['bars', 'By the bars'], ['hand', 'By hand']] as const, this.byHand ? 'hand' : 'bars', (v) => this.mode(v === 'hand'))}</div>
        ${this.bounds ? this.loops() : this.byHand || !this.tapping ? this.first() : this.tapAlong()}`}
      ${this.tuning ? this.pitches(t) : html`<button class="link-btn" id="s-pitch" @click=${() => { this.tuning = true; }}>Pitch${t.pitch ? `: ${this.pitchText(t.pitch)}` : ''} ›</button>`}`}
    </div>`;
  }
  // The bars, tapped along to.
  private tapAlong() {
    const n = this.taps.length, grid = tappedGrid(this.taps, 1), bar = grid && timeOf(grid, 1) - timeOf(grid, 0);
    const beats = parseInt(chartFor(itemOf(this.track))?.meter ?? '', 10) || 4;
    return html`<div class="s-first">
      <button class="primary-btn" id="s-tap" ?disabled=${!this.player.playing} @pointerdown=${() => this.tap()} @keydown=${(e: KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); this.tap(); } }}>${n ? `Tap on the 1 · ${n}` : 'Tap on the 1'}</button>
      <p>Play it, and tap on the 1 of each bar, starting with the first bar of a chorus. Four bars or more is best.</p>
      <div class="row-label"><span class="fine" id="s-tempo">${bar ? `A bar is ${bar.toFixed(2)} seconds (♩ = ${Math.round((60 * beats) / bar)} in ${beats})` : ''}</span>
        ${bar ? html`<button class="pill-btn" id="s-tapped" @click=${() => this.tapped()}>Use these bars</button>` : html`<button class="link-btn" id="s-by-loop" @click=${() => { this.tapping = false; this.taps = []; }}>Mark a chorus instead ›</button>`}</div></div>`;
  }
  // Before there are any: mark one while it plays.
  private first() {
    return html`<div class="s-first">
      <p>${this.marked == null ? (this.byHand ? 'Play it, and tap as your loop starts.' : 'Play it, and tap as a chorus (or any loop) starts. The rest follow from it.') : html`It starts at <b>${clock(this.marked, true)}</b>. Now tap as it comes to its end. You can set both exactly afterwards.`}</p>
      <div class="btn-row"><button class=${this.marked == null ? 'primary-btn' : 'ghost-btn'} id="s-mark-start" @click=${() => this.markStart()}>Starts here</button>
        <button class=${this.marked == null ? 'ghost-btn' : 'primary-btn'} id="s-mark-end" ?disabled=${this.marked == null} @click=${() => this.markEnd()}>Ends here</button></div>
      ${this.byHand ? (this.marking ? html`<button class="link-btn" id="s-mark-off" @click=${() => { this.marking = false; this.marked = null; this.follow(); }}>Cancel</button>` : nothing) : html`<button class="link-btn" id="s-by-taps" @click=${() => { this.tapping = true; this.marked = null; }}>Tap along with the bars instead ›</button>`}</div>`;
  }
  // The sizes of loop there are, by the bars.
  private pieces(grid: Grid, loop: Loop) {
    const size = this.size;
    return html`
      ${this.fresh === 'loop' ? html`<div class="setting s-fresh"><div><b>How many bars is that?</b><span>The loops after it, and smaller ones, go by this</span></div><div class="stepper" id="s-bars">${stepperButtons(loop.bars, (n) => this.count(n), 1, 200)}</div></div>` : nothing}
      ${this.fresh === 'chorus' || (this.fresh && loop.bars !== grid.chorus) ? html`<div class="setting"><div><b>Bars in a chorus</b></div><div class="stepper" id="s-chorus">${stepperButtons(grid.chorus, (n) => this.chorus(n), 1, 200)}</div></div>` : nothing}
      <div class="chips" id="s-sizes" role="group" aria-label="Loop">
        ${sizes(grid.chorus).map((n) => html`<button class="chip ${this.looping && size === n ? 'on' : ''}" data-size=${n} aria-pressed=${String(this.looping && size === n)} @click=${() => this.divide(n)}>${n === grid.chorus ? 'Chorus' : n === 1 ? '1 bar' : n}</button>`)}
        <button class="chip ${this.looping ? '' : 'on'}" id="s-whole" aria-pressed=${String(!this.looping)} @click=${() => this.setLooping(!this.looping)}>All</button>
      </div>`;
  }
  private loops() {
    const b = this.bounds!, { grid, loop, lead } = this.track;
    return html`
      ${this.byHand ? html`<div class="chips" id="s-sizes"><button class="chip" id="s-another" @click=${() => this.another()}>Mark another</button>
        <button class="chip ${this.looping ? '' : 'on'}" id="s-whole" aria-pressed=${String(!this.looping)} @click=${() => this.setLooping(!this.looping)}>All</button></div>` : this.pieces(grid!, loop!)}
      <div class="s-edges">
        ${(['start', 'end'] as const).map((e, i) => html`<button class="chip ${this.edge === e ? 'on' : ''}" id=${`s-${e}`} aria-pressed=${String(this.edge === e)} @click=${() => this.setEdge(e)}>${this.edge === e ? 'Done' : e === 'start' ? 'Set the start' : 'Set the end'}<small>${clock(b[i], true)}</small></button>`)}
      </div>
      ${this.edge ? html`<div class="s-nudge" id="s-nudge">
        ${NUDGES.map(([by, label, aria]) => html`<button data-by=${by} aria-label=${aria} @pointerdown=${(e: PointerEvent) => this.press(e, by)} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.move(by); this.hear(); } }}>${label}</button>`)}</div>
        ${this.byHand ? nothing : html`<div class="seg" id="s-rest">${segButtons([['rest', 'Push later ones'], ['one', 'Only this']] as const, this.rest ? 'rest' : 'one', (v) => { this.rest = v === 'rest'; })}</div>`}` : nothing}
      <label class="setting"><div><b>Lead-in</b><span>${this.byHand ? 'The two seconds before, each time round' : 'The bar before, each time round'}</span></div><input type="checkbox" id="s-lead" .checked=${live(lead)} @change=${(e: Event) => this.setLead((e.target as HTMLInputElement).checked)}></label>`;
  }
  private pitchText(p: number) { const half = Math.trunc(p), cents = Math.round((p - half) * 100); return [half ? `${half > 0 ? '+' : '−'}${Math.abs(half)}` : '', cents ? `${cents > 0 ? '+' : '−'}${Math.abs(cents)}¢` : ''].filter(Boolean).join(' ') || '0'; }
  private pitches(t: Track) {
    const step = (by: number) => this.pitch(t.pitch + by);
    return html`<div class="setting"><div><b>Pitch</b><span>Half steps, and cents for a recording that’s out of tune</span></div><output id="s-pitch-at">${this.pitchText(t.pitch)}</output></div>
      <div class="s-nudge" id="s-pitches">${([[-1, '−1', 'Down a half step'], [-0.05, '−5¢', 'Down 5 cents'], [0.05, '+5¢', 'Up 5 cents'], [1, '+1', 'Up a half step']] as const).map(([by, label, aria]) => html`<button aria-label=${aria} data-pitch=${by} @click=${() => step(by)}>${label}</button>`)}</div>`;
  }
}
