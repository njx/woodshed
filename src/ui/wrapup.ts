import { store } from '../store.js';
import { NEXT } from '../constants.js';
import { itemStatus } from '../plan.js';
import { levelSuggestion } from '../practice.js';
import { standings, wrapItems } from '../nextup.js';
import { todaysNextNote } from '../diary.js';
import { practicedMs, fmtDuration } from '../practicetime.js';
import { dateStr, niceDate } from '../dates.js';
import * as cmd from '../commands/index.js';
import { ICON, render, perform, closeSheet, openMenu } from './shell.js';
import { Dictation, canDictate } from './dictation.js';
import { customElement, state } from 'lit/decorators.js';
import { View, html, nothing, live, raw, openSheetView, segButtons } from './lit.js';
import type { Item, Level, Next } from '../types.js';

// The wrap-up, at the end of a session: everything played today with what comes next for it, filled
// in (with why, in a few words) to change or leave, and a note for next time. Closing it is all it
// takes: what's filled in stands, here or not (see nextup.ts).
export function openWrapUp(): void {
  const el = document.createElement('ws-wrap-up') as WrapUp;
  openSheetView(el, () => el.closed());
}

@customElement('ws-wrap-up')
export class WrapUp extends View {
  @state() listening = false;
  private dictation = new Dictation(() => this.text, (on) => { this.listening = on; }, () => this.write());
  get text() { return this.querySelector<HTMLTextAreaElement>('#w-note')!; }
  closed() {
    this.dictation.stop();
    render();
  }
  back = () => openWrapUp();

  render() {
    const ask = standings();
    const items = wrapItems();
    const ms = practicedMs();
    return html`
      <p class="eyebrow">${ms >= 60000 ? `${fmtDuration(ms)} today` : niceDate(dateStr(), { weekday: 'long' })}</p>
      <h2 class="sheet-title">${items.length ? 'What’s next for these?' : 'That’s it for today'}</h2>
      <ul class="wrap-list">${items.map((t) => this.row(t, ask(t)))}</ul>
      <label class="field-label" for="w-note">For next time</label>
      <div class="note-editor">
        <textarea id="w-note" rows="3" placeholder="What got better, what didn’t, what to think about…" .value=${live(todaysNextNote()?.text ?? '')} @input=${() => this.write()}></textarea>
        ${canDictate ? html`<button class="mic-btn ${this.listening ? 'on' : ''}" id="w-mic" aria-label="Dictate" @click=${() => this.dictation.toggle()}>${raw(ICON.mic)}</button>` : nothing}
      </div>
      <button class="primary-btn" id="w-done" @click=${closeSheet}>Done</button>`;
  }
  private row(t: Item, s: ReturnType<ReturnType<typeof standings>>) {
    const off = itemStatus(t) === 'off';
    const sug = off ? null : levelSuggestion(t);
    return html`<li data-wrap=${t.id}>
      <div class="wrap-name"><b>${t.name}</b><small>${off ? 'Left out' : s.why}</small></div>
      ${off ? html`<button class="pill-btn" data-put-back @click=${() => this.status(t, 'on')}>Put it back</button>` : html`
        <div class="wrap-next"><div class="seg" role="group" aria-label="What’s next for ${t.name}">${segButtons(NEXT.map((x) => [x.v, x.label] as const), s.next, (v: Next) => this.pick(t, v))}</div>
        <button class="icon-btn small" aria-label="More for ${t.name}" @click=${(e: Event) => this.more(e.currentTarget as HTMLElement, t)}>⋯</button></div>`}
      ${sug?.up ? html`<div class="suggest up"><span>${sug.text}</span>
        <button class="pill-btn" data-level=${sug.to} @click=${() => { perform(cmd.updateItem, { item: t.id, level: sug.to as Level }); this.requestUpdate(); }}>Yes</button>
        <button class="link-btn" data-not-yet @click=${() => { perform(cmd.notYet, { item: t.id }); this.requestUpdate(); }}>Not yet</button></div>` : nothing}
    </li>`;
  }
  private pick(t: Item, next: Next) {
    perform(cmd.setNext, { item: t.id, next });
    this.requestUpdate();
  }
  private status(t: Item, status: 'on' | 'off' | 'focus') {
    perform(cmd.updateItem, { item: t.id, status });
    this.requestUpdate();
  }
  private more(anchor: HTMLElement, t: Item) {
    openMenu(anchor, [
      t.focus ? { label: 'No longer Focus', fn: () => this.status(t, 'on') } : { label: 'Keep it in (Focus)', fn: () => this.status(t, 'focus') },
      { label: 'Leave it out from now on', fn: () => this.status(t, 'off') },
    ]);
  }
  private write() {
    perform(cmd.setNextNote, { text: this.text.value });
  }
}

/** Whether there's anything to wrap up: something was played today. */
export const canWrapUp = (): boolean => store.state.log.some((e) => e.date === dateStr());
