import { store } from '../store.js';
import { active, activeNow, timeOn } from '../active.js';
import { exTimer } from '../extimer.js';
import { metronome } from '../metronome.js';
import { fmtClock, fmtDuration } from '../practicetime.js';
import { isPlanItemPlayed, itemById } from '../practice.js';
import * as cmd from '../commands/index.js';
import { ICON, hintDone, onRender, perform, toast } from './shell.js';
import { customElement, property } from 'lit/decorators.js';
import { View, html, nothing, raw } from './lit.js';
import type { Id, Item, PlanItem } from '../types.js';

// Start and Stop, for the one thing being practiced now (see active.ts): on a card in today's set, and in a tune's
// or exercise's details. Going, it shows the time: what's left, for an exercise with a timer set (extimer.ts),
// or how long it's had today.

/** What's left on something's timer, or the time it's had today: as a clock. */
export function clockFor(itemId: Id): string {
  const s = exTimer.state;
  return s?.itemId === itemId && !s.done ? fmtClock(Math.ceil(exTimer.left() / 1000) * 1000) : fmtClock(timeOn(itemId));
}

export function stopNow(): void {
  const now = activeNow();
  if (!perform(cmd.stopItem, {})) return;
  const ms = now ? timeOn(now.t.id) : 0;
  if (!now || ms < 60000) return;
  const { t, it } = now;
  toast(`${t.name}: ${fmtDuration(ms)} today`, isPlanItemPlayed(it) ? undefined
    : { label: 'Mark played', fn: () => perform(cmd.markPlayed, { item: t.id, entry: it.pid }) });
}

@customElement('ws-start')
export class StartButton extends View {
  @property({ attribute: false }) item!: Item;
  /** Its place in today's set (none: it's put there as it's started). */
  @property({ attribute: false }) it: PlanItem | undefined;
  @property({ attribute: false }) going: Id | null = null; // what's going now, so it's drawn again as that changes
  @property({ attribute: false }) changed: () => void = () => {};
  private tick: ReturnType<typeof setInterval> | undefined;
  private off: (() => void) | null = null;
  connectedCallback() {
    super.connectedCallback();
    this.tick = setInterval(() => { if (this.mine) this.requestUpdate(); }, 1000);
    this.off = exTimer.subscribe(() => this.requestUpdate());
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this.tick);
    this.off?.();
  }
  private get mine(): boolean {
    const a = active();
    return !!a && a.itemId === this.item.id && (!this.it || a.pid === this.it.pid);
  }
  render() {
    const t = this.item, on = this.mine;
    const spent = on || this.it?.warmup ? 0 : timeOn(t.id);
    const minutes = !on && t.type === 'exercise' && !this.it?.warmup && !spent ? exTimer.minutes(t) : null;
    const time = on ? clockFor(t.id) : '';
    return html`${spent >= 60000 ? html`<span class="spent" aria-label="${fmtDuration(spent)} today">${fmtDuration(spent)}</span>` : nothing}<button class="start-btn ${on ? 'on' : ''}"
      aria-label=${on ? `Stop ${t.name}, ${time}` : `Start ${t.name}`} @click=${(e: Event) => this.toggle(e)}>${raw(on ? ICON.stop : ICON.play)}<span>${on ? time : minutes ? `${minutes} min` : 'Start'}</span></button>`;
  }
  private toggle(e: Event) {
    e.stopPropagation();
    if (this.mine) stopNow();
    else if (perform(cmd.startItem, { item: this.item.id, ...(this.it ? { entry: this.it.pid } : {}) })) hintDone('start');
    this.requestUpdate();
    this.changed();
  }
}

// An exercise with a timer set: it starts with the exercise (with what's left of it, if it's been going today), and
// stops with it.
let last: Id | null = null, lastItem: Id | null = null;
function follow() {
  const a = active(), s = exTimer.state;
  if ((a?.id ?? null) === last) return;
  last = a?.id ?? null;
  // (A metronome or bass left going for the last thing isn't for this one.)
  const ms = metronome.state;
  if (ms.running && ms.itemId && ms.itemId === lastItem) metronome.stop();
  lastItem = a?.itemId ?? null;
  const t = a && itemById(a.itemId), warmup = a && store.state.plan?.items.find((i) => i.pid === a.pid)?.warmup;
  if (s && s.itemId !== t?.id) exTimer.stop();
  if (t?.type !== 'exercise' || warmup || (s?.itemId === t.id && !s.done)) return;
  const left = (exTimer.minutes(t) ?? 0) - timeOn(t.id) / 60000;
  if (left > 0.5) exTimer.start(t.id, left);
}
/** As the app opens (what was going goes on, and so does its timer). */
export function followActive(): void {
  last = active()?.id ?? null;
  lastItem = active()?.itemId ?? null;
  onRender(follow);
}
