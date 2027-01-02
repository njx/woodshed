import { itemById } from '../practice.js';
import { active } from '../active.js';
import { clockFor, followActive } from './active.js';
import { openItem } from './item.js';
import { exTimer, MIN_MINUTES, MAX_MINUTES } from '../extimer.js';
import { fmtClock, fmtDuration } from '../practicetime.js';
import * as cmd from '../commands/index.js';
import { onlyWithTunes } from '../plan.js';
import { ICON, onRender, render, perform, ui } from './shell.js';
import { customElement, property, state } from 'lit/decorators.js';
import { View, html, nothing, raw, openSheetView } from './lit.js';
import type { Exercise } from '../types.js';

// The timer for practicing an exercise (see extimer.ts): its sheet, a chip on the exercise's card
// and a row in its details, a small pill on every screen while it runs, and its alarm.

const DEFAULT_MINUTES = 5; // to start from, for an exercise with no time of its own
const LATE_MS = 60000; // ended longer ago than this: it says how long ago

// (Rounded up, so it's at 0:00 only when it's done.)
const clock = (ms: number) => fmtClock(Math.ceil(ms / 1000) * 1000);
const mine = (t: Exercise) => (exTimer.state?.itemId === t.id ? exTimer.state : null);

// Shows the timer, so it's drawn again as that goes.
class TimerView extends View {
  private unsubscribe: (() => void) | null = null;
  connectedCallback() {
    super.connectedCallback();
    this.unsubscribe = exTimer.subscribe(() => this.requestUpdate());
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    this.unsubscribe?.();
  }
}

export function openExTimer(t: Exercise, back?: () => void): void {
  const el = document.createElement('ws-ex-timer') as TimerSheet;
  el.item = t;
  el.minutes = exTimer.minutes(t) ?? DEFAULT_MINUTES;
  el.first = !t.timer;
  openSheetView(el, () => { render(); back?.(); });
}

@customElement('ws-ex-timer')
export class TimerSheet extends TimerView {
  @property({ attribute: false }) item!: Exercise;
  @state() minutes = DEFAULT_MINUTES;
  first = false; // it had no usual time as this opened: what's set here is that, and is kept

  // Its usual time, every day.
  private usual(minutes: number) {
    perform(cmd.updateItem, { item: this.item.id, timer: minutes });
    exTimer.setMinutes(this.item.id, minutes); // (today's too, if that was changed)
    this.requestUpdate();
  }
  start() {
    if (this.first && !this.item.timer) this.usual(this.minutes);
    exTimer.start(this.item.id, this.minutes);
    if (active()?.itemId !== this.item.id && !onlyWithTunes(this.item)) perform(cmd.startItem, { item: this.item.id }); // (and the exercise with it)
  }
  // Going, the time left changes; otherwise how long it's set for: from now on if it had no time
  // yet, or else for today.
  change(d: number) {
    const s = mine(this.item);
    if (s && !s.done) return exTimer.add(d);
    this.minutes = Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, this.minutes + d));
    if (this.first) this.usual(this.minutes);
    else exTimer.setMinutes(this.item.id, this.minutes);
  }
  render() {
    const t = this.item, s = mine(t), other = !s && exTimer.state && !exTimer.state.done ? itemById(exTimer.state.itemId) : null;
    const going = !!s && !s.done, running = going && s.endAt != null;
    const step = (d: number) => html`<button data-step=${d} aria-label="${Math.abs(d)} minute${Math.abs(d) > 1 ? 's' : ''} ${d < 0 ? 'less' : 'more'}" @click=${() => this.change(d)}>${d < 0 ? '−' : '+'}${Math.abs(d)}</button>`;
    return html`
      <p class="eyebrow">Timer · ${t.name}</p>
      <div class="metro-bpm">
        ${[-5, -1].map(step)}
        <div class="bpm-readout"><output id="xt-time">${going ? clock(exTimer.left()) : clock(this.minutes * 60000)}</output><small>${running ? 'LEFT' : going ? 'PAUSED' : 'MINUTES'}</small></div>
        ${[1, 5].map(step)}
      </div>
      <div class="metro-actions">
        <button class="ghost-btn" id="xt-stop" ?disabled=${!going} @click=${() => exTimer.stop()}>Reset</button>
        ${running ? html`<button class="primary-btn metro-go on" id="xt-go" @click=${() => exTimer.pause()}><span>Pause</span></button>`
        : html`<button class="primary-btn metro-go" id="xt-go" @click=${() => (going ? exTimer.resume() : this.start())}>${raw(ICON.play)}<span>${going ? 'Resume' : 'Start'}</span></button>`}
      </div>
      ${other ? html`<p class="fine">Starting this stops the timer for ${other.name}.</p>` : nothing}
      ${this.first ? html`<p class="fine">${t.timer ? `Set to ${t.timer} min from now on.` : 'What you set here is kept, for every day.'}</p>`
        : !going && this.minutes !== t.timer ? html`<p class="fine xt-usual">${this.minutes} min for today; usually ${t.timer}. <button class="link-btn" id="xt-usual" @click=${() => this.usual(this.minutes)}>Use ${this.minutes} every day</button></p>`
        : html`<p class="fine">Usually ${t.timer} min; a change here is for today.</p>`}
      <p class="fine">It rings while Woodshed is open, and keeps the screen on. In another app you won’t hear it.</p>`;
  }
}

// In its details, like the tempo's row.
@customElement('ws-ex-timer-row')
export class TimerRow extends TimerView {
  @property({ attribute: false }) item!: Exercise;
  @property({ attribute: false }) open!: () => void;
  render() {
    const s = mine(this.item), minutes = exTimer.minutes(this.item);
    return html`<div class="field-label row-label"><span>Timer</span></div>
      <button class="timer-row" id="x-timer" @click=${() => this.open()}>
        <span class="tr-main">${s && !s.done ? html`<b>${clock(exTimer.left())}</b> ${s.endAt == null ? 'left, paused' : 'left'}` : minutes ? html`<b>${minutes} min</b>${this.item.timer && minutes !== this.item.timer ? ` today · usually ${this.item.timer}` : ''}` : 'No time set'}</span>
        <span class="tr-open">${raw(ICON.timer)}Timer</span>
      </button>`;
  }
}

export function mountExTimer(): void {
  const pill = document.body.appendChild(document.createElement('ws-ex-timer-pill')) as TimerPill;
  onRender(() => pill.requestUpdate());
  setInterval(() => { if (active() && !exTimer.state) pill.requestUpdate(); }, 1000);
  followActive();
  for (const [id, timer] of Object.entries(exTimer.setForADay())) {
    const t = itemById(id);
    if (t?.type === 'exercise' && !t.timer) perform(cmd.updateItem, { item: id, timer });
  }
  exTimer.restore();
}

// On every screen: what's left (tap for the timer), or off Today, how long what's being practiced has had (tap for
// its details); and once a timer's done, over everything, that it is,
// until it's stopped.
@customElement('ws-ex-timer-pill')
export class TimerPill extends TimerView {
  render() {
    const s = exTimer.state;
    if (!s) return this.going();
    const found = itemById(s.itemId), t = found?.type === 'exercise' ? found : null; // (it may have been deleted)
    if (!s.done) {
      const left = clock(exTimer.left());
      return html`<div class="extimer-pill ${s.endAt == null ? 'paused' : ''}"><button aria-label="Timer${t ? ` for ${t.name}` : ''}, ${left} left" @click=${() => (t ? openExTimer(t) : exTimer.stop())}>${raw(ICON.timer)}<b>${left}</b></button></div>`;
    }
    const late = Date.now() - s.endAt!;
    return html`<div class="extimer-done ${exTimer.ringing ? 'ringing' : ''}" role="alertdialog" aria-label="Time’s up">
      ${raw(ICON.timer)}
      <div><b>Time’s up</b><span>${[t?.name, fmtDuration(s.ms)].filter(Boolean).join(' · ')}${late > LATE_MS ? `, ended ${fmtDuration(late)} ago` : ''}</span></div>
      <button class="pill-btn" id="xt-more" @click=${() => exTimer.add(1)}>+1 min</button>
      <button class="pill-btn stop" id="xt-done" @click=${() => exTimer.stop()}>Stop</button>
    </div>`;
  }
  private going() {
    const a = active(), t = a && itemById(a.itemId);
    if (!t || ui.tab === 'today') return nothing; // (its card shows it there)
    return html`<div class="extimer-pill active-pill"><button aria-label="Practicing ${t.name}, ${clockFor(t.id)}" @click=${() => openItem(t.id, { pid: a.pid })}><span class="pt-dot" aria-hidden="true"></span><b>${clockFor(t.id)}</b></button></div>`;
  }
}
