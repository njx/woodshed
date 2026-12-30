import { store } from '../store.js';
import { TRANSPOSITIONS } from '../constants.js';
import { concertName, shapeOf, writtenName, writtenNote, type Loudness, type Steadiness } from '../pitch.js';
import { tuner, TRACE_SECONDS, LONG_TONE_MS } from '../tuning.js';
import { toneDays, tonesOn, type ToneDay } from '../longtones.js';
import { addDays, dateStr, parseDate } from '../dates.js';
import { ICON, closeSheet, perform } from './shell.js';
import { drone } from '../drone.js';
import './drone.js';
import * as cmd from '../commands/index.js';
import { customElement, state } from 'lit/decorators.js';
import { View, html, svg, raw, nothing, openSheetView, type TemplateResult } from './lit.js';
import type { TracePoint } from '../tuning.js';

// Tuner: a dial for the note you're playing now, and a trace of the last few seconds of sound
// underneath (handy for long tones: you can see the pitch sag at the end of a breath). It stands
// still in a silence. Under that, how long the note has lasted (then the last note's length) and how
// steady it is, and with long-tone tracking on, the note's longest (or steadiness) each day lately
// and today's tries (see longtones.ts). Notes are named as written for the instrument being viewed, with its octave.

const IN_TUNE = 5; // cents either side that count as in tune
const HOLD_MS = 600; // keep showing the last note this long after the sound stops
const HISTORY_DAYS = 10; // days with long tones on a note in its chart (from the last 90)

// Long tones, while tracking (in the full tuner or the mini one), are saved, with Undo.
tuner.onLongTone((tone) => perform(cmd.logLongTone, tone));

export function openTuner(opts: { back?: () => void } = {}) {
  const el = document.createElement('ws-tuner') as TunerSheet;
  openSheetView(el, () => {
    if (!el.mini) tuner.stop(); // (closing to the mini tuner keeps it listening)
    opts.back?.();
  });
}

// Long tones: the tuner with long-tone tracking on (from a tap, on the Long tones exercise).
export function openLongTones(opts: { back?: () => void } = {}) {
  openTuner(opts);
  tuner.setTracking(true);
}

interface Reading { note: TemplateResult; cents: string; hz: string; good: boolean; off: 'sharp' | 'flat' }
// The note's length so far (sounding), or the last note's, named as written; and how steady it is.
interface Length { label: string; secs: string; steady: string; loud: string }
// What the long-tone chart can show for each day. The scores go to 100; the cents to the most there's been
// (at least `least`, so a cent or two doesn't fill it).
type HistBy = 'length' | 'steady' | 'drift' | 'wobble' | 'volume';
const HIST: Record<HistBy, { label: string; each: string; value: (d: ToneDay) => number | null; fmt: (v: number) => string; bar: (v: number) => string; top?: number; least?: number }> = {
  length: { label: 'Length', each: 'longest', value: (d) => d.ms / 1000, fmt: (v) => `${v.toFixed(1)} s`, bar: (v) => v.toFixed(1) },
  steady: { label: 'Steadiness', each: 'average steadiness', value: (d) => d.steady, fmt: String, bar: String, top: 100 },
  drift: { label: 'Drift', each: 'average drift', value: (d) => d.drift, fmt: (v) => cents(v), bar: (v) => cents(v).replace('¢', ''), least: 20 },
  wobble: { label: 'Wobble', each: 'average wobble', value: (d) => d.wobble, fmt: (v) => `±${v}¢`, bar: String, least: 20 },
  volume: { label: 'Volume', each: 'how uneven the volume was,', value: (d) => d.spread, fmt: (v) => `±${v.toFixed(1)} dB`, bar: (v) => v.toFixed(1), least: 3 },
};
const STEADY_MS = 1000; // a note's steadiness is shown once it's lasted this long

// How steady a note is, in words: in cents, its average (+ sharp), drift, and wobble.
const cents = (c: number) => { const r = Math.round(c); return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)}¢`; };
const steadyParts = (s: Steadiness) => `${cents(s.avg)} avg · drift ${cents(s.drift)} · wobble ±${Math.round(s.wobble)}¢`;

// How loud a note was, in words: its level, how even it was, and what it did.
const loudParts = (l: Loudness) => `Volume ${String(l.avg).replace('-', '−')} dB ±${l.spread.toFixed(1)} · ${shapeOf(l).text}`;
// …and drawn: its level from start to end. (At least 12 dB top to bottom, so an even one looks it.)
function loudLine(l: Loudness) {
  const W = 56, H = 16, mid = (Math.max(...l.curve) + Math.min(...l.curve)) / 2, range = Math.max(12, Math.max(...l.curve) - Math.min(...l.curve));
  const points = l.curve.map((v, i) => `${(2 + (i / (l.curve.length - 1)) * (W - 4)).toFixed(1)},${(H / 2 - ((v - mid) / range) * (H - 4)).toFixed(1)}`);
  return html`<svg class="t-loud-line" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points=${points.join(' ')}/></svg>`;
}

@customElement('ws-tuner')
export class TunerSheet extends View {
  @state() a4 = 440;
  @state() reading: Reading | null = null; // the note being played (held a moment after it stops)
  @state() length: Length | null = null;
  @state() heard = false; // anything yet
  @state() error = false; // no microphone
  @state() tracking = false; // saving long tones
  @state() droning = drone.on; // the drone's controls are shown
  @state() histBy: HistBy = 'length'; // what the long-tone chart shows
  mini = false;
  private raf: number | null = null;
  private unsub: (() => void) | null = null;
  private shown = 0; // needle angle, eased
  private lastText = 0;

  connectedCallback() {
    super.connectedCallback();
    this.a4 = store.state.settings.a4 || 440;
    this.unsub = tuner.subscribe((st) => { this.error = !!st.error; this.tracking = st.tracking; });
    this.tracking = tuner.state.tracking;
    tuner.setMini(false); // the full tuner instead, while it's open
    tuner.start();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      if (now - this.lastText >= 30) {
        this.lastText = now;
        if (!this.error) this.read(now);
      }
      this.drawNeedle();
      this.drawTrace();
    };
    this.raf = requestAnimationFrame(loop);
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    cancelAnimationFrame(this.raf ?? 0);
    this.unsub?.();
  }
  setA4(d: number) {
    this.a4 = Math.max(430, Math.min(450, this.a4 + d));
    perform(cmd.changeSettings, { a4: this.a4 });
  }
  // Keep listening in a small tuner on top of everything, and go back to the set.
  toMini() {
    if (!tuner.state.running) return;
    this.mini = true;
    tuner.setMini(true);
    closeSheet();
  }

  render() {
    const view = store.state.settings.view;
    const r = this.reading;
    return html`
      <div class="row-label tuner-head"><p class="eyebrow">Tuner${view !== 'c' ? ` · ${TRANSPOSITIONS[view].label}` : ''}</p>
        <span class="tuner-links"><button class="link-btn" id="t-drone" aria-expanded=${String(this.droning)} @click=${() => { this.droning = !this.droning; }}>${raw(ICON.play)}Drone</button>
        <button class="link-btn" id="t-mini" @click=${() => this.toMini()}>${raw(ICON.tuner)}Mini tuner</button></span></div>
      ${this.droning ? html`<ws-drone class="tuner-drone"></ws-drone>` : nothing}
      <div class="tuner-dial ${r ? 'live' : ''} ${!r ? '' : r.good ? 'good' : r.off}" id="t-dial">
        <svg viewBox="-100 -100 200 200" aria-hidden="true">
          <circle class="t-ring" r="88"/>
          ${ticks()}
          <g id="t-needle" class="t-needle"><line x1="0" y1="-60" x2="0" y2="-96"/><circle cy="-88" r="7"/></g>
        </svg>
        <div class="t-readout">
          <b id="t-note">${r ? r.note : '–'}</b>
          <span id="t-cents">${this.error ? 'No microphone' : r ? r.cents : this.heard ? '' : 'Play a note'}</span>
        </div>
      </div>
      <canvas class="tuner-trace" id="t-trace" aria-label="Pitch over the last ${TRACE_SECONDS} seconds of sound"></canvas>
      <div class="t-len-row">
        <p class="t-len" id="t-len">${this.length ? html`<span>${this.length.label}</span> <b>${this.length.secs}</b>` : ''}</p>
        <button class="chip ${this.tracking ? 'on' : ''}" id="t-track" aria-pressed=${String(this.tracking)} @click=${() => tuner.setTracking(!this.tracking)}>Track long tones</button>
      </div>
      <p class="t-steady" id="t-steady">${this.length?.steady ?? ''}</p>
      <p class="t-steady" id="t-loud">${this.length?.loud ?? ''}</p>
      ${this.tracking ? this.history() : nothing}
      <div class="tuner-foot">
        <span id="t-hz" class="fine">${r ? r.hz : ''}</span>
        <div class="t-a4">
          <button class="pill-btn" data-a4="-1" aria-label="Lower reference" @click=${() => this.setA4(-1)}>−</button>
          <span>A = <b id="t-a4">${this.a4}</b> Hz</span>
          <button class="pill-btn" data-a4="1" aria-label="Raise reference" @click=${() => this.setA4(1)}>+</button>
        </div>
      </div>
      <p class="fine" id="t-msg">${this.error ? 'The tuner needs the microphone. Allow it in your browser’s settings and try again.'
        : view !== 'c' ? `Notes are shown as written for ${TRANSPOSITIONS[view].label.toLowerCase()}, with concert pitch underneath.` : ''}</p>
    `;
  }

  read(now: number) {
    const len = tuner.lengths.length;
    const view = store.state.settings.view;
    this.length = len && {
      label: len.sounding ? 'This note' : `Last note, ${writtenNote(len.midi, view)}`, secs: `${(len.ms / 1000).toFixed(1)} s`,
      steady: len.steady && len.ms >= STEADY_MS ? `Steadiness ${len.steady.score} · ${steadyParts(len.steady)}` : '',
      loud: len.loud && len.ms >= STEADY_MS ? loudParts(len.loud) : '',
    };
    const last = tuner.last;
    if (last) this.heard = true;
    if (!last || now - last.at >= HOLD_MS) { this.reading = null; return; }
    const c = Math.round(last.cents);
    this.reading = {
      // The note and its octave as written (for a transposing instrument, with concert pitch under it).
      note: html`<span class="t-name">${writtenName(last.midi, view)}<sub>${writtenNote(last.midi, view).slice(writtenName(last.midi, view).length)}</sub></span>${
        view === 'c' ? '' : html`<small>concert ${concertName(last.midi)}</small>`}`,
      cents: Math.abs(c) <= IN_TUNE ? 'In tune' : `${c > 0 ? '+' : '−'}${Math.abs(c)} cents ${c > 0 ? 'sharp' : 'flat'}`,
      hz: `${last.hz.toFixed(1)} Hz`,
      good: Math.abs(last.cents) <= IN_TUNE,
      off: last.cents > 0 ? 'sharp' : 'flat',
    };
  }

  // The note's long tones lately (the note sounding, or the last one): its longest each day, or
  // their average steadiness; and today's tries at it.
  history() {
    const midi = tuner.lengths.length?.midi;
    const min = `${LONG_TONE_MS / 1000} seconds`;
    if (midi == null) return html`<p class="fine t-hist-none" id="t-hist">Hold a note for ${min} or more and it’s saved here, to see your long tones get longer and steadier.</p>`;
    const name = writtenNote(midi, store.state.settings.view);
    const today = dateStr();
    const all = toneDays(store.state.longTones, midi, addDays(today, -89));
    if (!all.length) return html`<p class="fine t-hist-none" id="t-hist">No long tones on ${name} yet: hold it for ${min} or more.</p>`;
    const by = this.histBy, { value, fmt, bar, each, top: most, least = 0 } = HIST[by];
    const days = all.filter((d) => value(d) != null).slice(-HISTORY_DAYS);
    const top = most ?? Math.max(least, ...days.map((d) => Math.abs(value(d)!)));
    const now = days.at(-1)?.date === today ? days.at(-1)! : null;
    const past = days.filter((d) => d !== now).map((d) => value(d)!);
    // (The best before: for drift and wobble, the least.)
    const before = !past.length ? null : by === 'length' || by === 'steady' ? Math.max(...past) : past.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
    let month = -1;
    const chips = (Object.keys(HIST) as HistBy[]).map((b) => html`<button class="chip ${by === b ? 'on' : ''}" data-by=${b} @click=${() => { this.histBy = b; }}>${HIST[b].label}</button>`);
    return html`<div class="t-hist" id="t-hist">
      <div class="t-hist-top"><p class="t-hist-head"><b>${name}</b> · ${each} each day</p>
        <div class="chips">${chips}</div></div>
      ${days.length ? html`
        ${now && before != null ? html`<p class="t-hist-vs">Today ${fmt(value(now)!)} · ${by === 'length' || by === 'steady' ? 'before' : 'least before'} ${fmt(before)}</p>` : nothing}
        <div class="t-bars" role="img" aria-label=${`${name} long tones, ${each} each day: ${days.map((d) => `${d === now ? 'today' : d.date} ${fmt(value(d)!)}`).join(', ')}`}>${days.map((d) => {
          const date = parseDate(d.date);
          const newMonth = date.getMonth() !== month;
          month = date.getMonth();
          const v = value(d)!;
          return html`<div class="t-bar ${d === now ? 'today' : ''} ${by === 'drift' ? (v < 0 ? 'flat' : 'sharp') : ''}" data-date=${d.date}>
            <div class="t-bar-fill"><span class="t-bar-v">${bar(v)}</span><i style="height: ${Math.max(3, (Math.abs(v) / top) * 82).toFixed(1)}%"></i></div>
            <span class="t-bar-d">${d === now ? 'Today' : date.getDate()}<small>${newMonth && d !== now ? date.toLocaleDateString('en', { month: 'short' }) : ''}</small></span></div>`;
        })}</div>` : html`<p class="fine">No steadiness for ${name} yet: it’s measured on long tones from now on.</p>`}
      ${this.tries(midi, today)}
    </div>`;
  }

  // Today's tries at a note, in order: how long, and how steady.
  tries(midi: number, today: string) {
    const ts = tonesOn(store.state.longTones, midi, today);
    if (!ts.length) return nothing;
    const top = Math.max(...ts.map((t) => t.ms));
    return html`<p class="t-tries-head"><span>Today’s tries</span><span>length · steadiness</span></p>
      <ol class="t-tries" id="t-tries">${ts.map((t, i) => html`<li class="t-try" data-ms=${t.ms}>
        <span class="t-try-n">${i + 1}</span><span class="t-try-bar"><i style="width: ${((t.ms / top) * 100).toFixed(1)}%"></i></span>
        <b>${(t.ms / 1000).toFixed(1)} s</b><span class="t-try-s">${t.steady ? t.steady.score : '–'}</span>
        ${t.steady ? html`<small>${steadyParts(t.steady)}</small>` : nothing}
        ${t.loud ? html`<small class="t-try-loud">${loudLine(t.loud)}${loudParts(t.loud)}</small>` : nothing}</li>`)}</ol>`;
  }

  drawNeedle() {
    const needle = this.querySelector('#t-needle');
    if (!needle) return;
    const last = tuner.last;
    const live = last && performance.now() - last.at < HOLD_MS;
    const target = live ? Math.max(-50, Math.min(50, last.cents)) * 1.2 : 0; // ±50 cents = ±60°
    this.shown += (target - this.shown) * 0.25;
    needle.setAttribute('transform', `rotate(${this.shown.toFixed(2)})`);
  }

  // The trace: newest on the right, in tune along the middle, ±50 cents top to bottom. (Its clock
  // runs only while there's sound: see PitchTrace.)
  drawTrace() {
    const canvas = this.querySelector<HTMLCanvasElement>('#t-trace');
    if (!canvas) return;
    const g = canvas.getContext('2d')!; // (a 2d context is always there for a canvas)
    const view = store.state.settings.view;
    const dpr = devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const css = getComputedStyle(canvas);
    const y = (c: number) => h / 2 - (Math.max(-50, Math.min(50, c)) / 50) * (h / 2 - 6);
    const now = tuner.trace.now;
    const x = (t: number) => w - ((now - t) / (TRACE_SECONDS * 1000)) * w;
    // In-tune band and centre line.
    g.fillStyle = css.getPropertyValue('--t-band');
    g.fillRect(0, y(IN_TUNE), w, y(-IN_TUNE) - y(IN_TUNE));
    g.strokeStyle = css.getPropertyValue('--t-grid');
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    // The pitch line, broken at silences and note changes, with each note's name where it starts.
    g.lineWidth = 2.5;
    g.lineJoin = 'round';
    g.font = '600 12px system-ui, sans-serif';
    let prev: TracePoint | null = null; // (only ever a point with a note: cents and midi set)
    for (const p of tuner.trace.points) {
      if (p.cents == null) { prev = null; continue; } // (midi is null just when cents is)
      if (!prev || prev.midi !== p.midi) {
        g.fillStyle = css.getPropertyValue('--t-label');
        g.fillText(writtenNote(p.midi!, view), Math.max(2, x(p.t) + 3), 14);
        prev = null;
      }
      if (prev) {
        const good = Math.abs(p.cents) <= IN_TUNE;
        g.strokeStyle = css.getPropertyValue(good ? '--t-good' : p.cents > 0 ? '--sharp' : '--flat');
        g.beginPath(); g.moveTo(x(prev.t), y(prev.cents!)); g.lineTo(x(p.t), y(p.cents)); g.stroke();
      }
      prev = p;
    }
  }
}

// The mini tuner: while it's on, a small pill on every screen with the note and how far off it is.
// Tap it for the full tuner; × stops listening.
export function mountTunerPill() {
  document.body.appendChild(document.createElement('ws-tuner-pill'));
}

@customElement('ws-tuner-pill')
export class TunerPill extends View {
  @state() on = false;
  private raf: number | null = null;
  private shown = 0;
  connectedCallback() {
    super.connectedCallback();
    tuner.subscribe((st) => {
      this.on = st.running && st.mini;
      document.body.classList.toggle('has-tuner-pill', this.on);
      cancelAnimationFrame(this.raf ?? 0);
      if (this.on) this.raf = requestAnimationFrame(() => this.tick());
    });
  }
  // The note and the dot that shows how far off it is (from an animation frame).
  tick() {
    const pill = this.querySelector<HTMLElement>('.tuner-pill');
    if (!pill) return;
    const last = tuner.last;
    const live = last && performance.now() - last.at < HOLD_MS;
    pill.querySelector('.tp-note')!.textContent = live ? writtenName(last.midi, store.state.settings.view) : '–';
    const target = live ? Math.max(-50, Math.min(50, last.cents)) : 0;
    this.shown += (target - this.shown) * 0.3;
    pill.querySelector<HTMLElement>('.tp-dot')!.style.left = `${50 + this.shown}%`;
    pill.classList.toggle('live', !!live);
    pill.classList.toggle('good', !!live && Math.abs(last.cents) <= IN_TUNE);
    pill.classList.toggle('flat', !!live && last.cents < -IN_TUNE);
    this.raf = requestAnimationFrame(() => this.tick());
  }
  render() {
    return html`<div class="tuner-pill" ?hidden=${!this.on}>
      <button class="tp-open" aria-label="Open the tuner" @click=${() => openTuner()}><b class="tp-note">–</b>
        <span class="tp-meter" aria-hidden="true"><i class="tp-zero"></i><i class="tp-dot"></i></span></button>
      <button class="tp-stop" aria-label="Stop the tuner" @click=${() => tuner.stop()}>${raw(ICON.skip)}</button></div>`;
  }
}

function ticks() {
  const lines = [];
  for (let c = -50; c <= 50; c += 10) {
    const big = c % 50 === 0 || c === 0;
    lines.push(svg`<line class="t-tick ${c === 0 ? 'zero' : ''}" x1="0" y1=${big ? -74 : -78} x2="0" y2="-84" transform="rotate(${c * 1.2})"/>`);
  }
  return svg`${lines}<text class="t-lbl" x="-58" y="-22">♭</text><text class="t-lbl" x="50" y="-22">♯</text>`;
}
