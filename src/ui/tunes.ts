import { store } from '../store.js';
import { ago } from '../dates.js';
import { alphabetical, sortName } from '../util.js';
import { itemStats } from '../practice.js';
import { beenAWhile, focusPlaces } from '../nextup.js';
import { ICON, ui, saveUi, keysText, switchView, attachSwipe, perform, toast, type SwipeCard } from './shell.js';
import { inToday, onlyWithTunes } from '../plan.js';
import { pickTune } from './pickers.js';
import * as cmd from '../commands/index.js';
import { openItem } from './item.js';
import { openExercise, exerciseRow } from './exercise.js';
import { CATEGORIES, TRANSPOSITIONS } from '../constants.js';
import { customElement, state } from 'lit/decorators.js';
import { View, mount, html, nothing, live, raw, pips, priBadge, type TemplateResult } from './lit.js';
import type { Exercise, Id, Item, ItemStats, Tune } from '../types.js';

type Stats = Map<Id, ItemStats>;
// A library filter, for one kind of item.
interface Filter<T extends Item> { id: string; label: string; fn: (t: T, stats: Stats) => boolean | undefined }

// A row in a list of tunes or exercises: swiped right (in the library) it's added to today's set,
// which it then says.
export function itemRow(t: Item, main: TemplateResult, end: unknown): TemplateResult {
  const today = inToday(t);
  return html`
  <li class="row-wrap">
    <div class="swipe-bg" aria-hidden="true"><span class="bg-right">${raw(today ? ICON.check : ICON.plus)}${today ? 'In today’s set' : onlyWithTunes(t) ? 'With a tune…' : 'Add to today'}</span></div>
    <div class="row ${t.off ? 'off' : ''}" data-id=${t.id} role="button" tabindex="0">
      <div class="row-main">${main}</div>
      ${today ? html`<span class="today-mark" title="In today’s set">${raw(ICON.check)}</span>` : nothing}
      ${end}
    </div>
  </li>`;
}
// The A–Z index's letters: # for names starting with a number. A name's letter is the first
// it's alphabetized by (see sortName), without accents.
const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const AZ_MIN = 15; // (a shorter list doesn't need one)
export function letterOf(name: string): string {
  const c = sortName(name).normalize('NFD').charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}

// A tune's row in the library.
export function tuneRow(t: Tune, stats: Stats): TemplateResult {
  const s = stats.get(t.id);
  const keys = keysText(t);
  return itemRow(t, html`
      <b>${t.focus ? html`<span class="focus-mark" title="Focus">${raw(ICON.focus)}</span>` : nothing}${t.name}${t.mine ? html` <span class="mine">mine</span>` : nothing}${t.off ? html` <span class="off-mark">off</span>` : nothing}</b>
      <span class="row-sub">${keys ? html`<span class="row-key">${keys}</span> · ` : nothing}${t.style} · ${ago(s?.last)}${s?.count ? ` · ${s.count}×` : ''}</span>`,
  html`${pips(t.level)}${priBadge(t.priority)}`);
}
const awhile = (t: Item, s: Stats) => beenAWhile(t, s.get(t.id)?.last);
export const FILTERS: Filter<Tune>[] = [
  { id: 'all', label: 'All', fn: () => true },
  { id: 'while', label: 'Been a while', fn: awhile },
  { id: 'focus', label: 'Focus', fn: (t) => t.focus },
  { id: 'transcribe', label: 'Transcribe', fn: (t) => t.transcribe },
  { id: 'on', label: 'On', fn: (t) => !t.focus && !t.off },
  { id: 'off', label: 'Off', fn: (t) => t.off },
  { id: 'l3', label: 'Mastered', fn: (t) => t.level === 3 },
  { id: 'l2', label: 'Proficient', fn: (t) => t.level === 2 },
  { id: 'l1', label: 'Familiar', fn: (t) => t.level === 1 },
  { id: 'l0', label: "Don't know", fn: (t) => t.level === 0 },
  { id: 'p1', label: 'Critical', fn: (t) => t.priority === 1 },
  { id: 'p2', label: 'High', fn: (t) => t.priority === 2 },
  { id: 'mine', label: 'Mine', fn: (t) => t.mine },
];
const SORTS: Record<string, { label: string; fn: (a: Item, b: Item, s: Stats) => number }> = {
  priority: { label: 'Priority', fn: (a, b) => a.priority - b.priority || alphabetical(a, b) },
  name: { label: 'A–Z', fn: alphabetical },
  recent: { label: 'Recently played', fn: (a, b, s) => (s.get(b.id)?.last || '').localeCompare(s.get(a.id)?.last || '') || alphabetical(a, b) },
  stale: { label: 'Longest ago', fn: (a, b, s) => (s.get(a.id)?.last || '').localeCompare(s.get(b.id)?.last || '') || a.priority - b.priority },
  most: { label: 'Most played', fn: (a, b, s) => (s.get(b.id)?.count || 0) - (s.get(a.id)?.count || 0) || alphabetical(a, b) },
  level: { label: 'Familiarity', fn: (a, b) => (b.level ?? 0) - (a.level ?? 0) || a.priority - b.priority },
};

const EXERCISE_FILTERS: Filter<Exercise>[] = [
  { id: 'all', label: 'All', fn: () => true },
  { id: 'while', label: 'Been a while', fn: awhile },
  { id: 'always', label: 'Always', fn: (t) => t.always },
  { id: 'focus', label: 'Focus', fn: (t) => t.focus },
  { id: 'on', label: 'On', fn: (t) => !t.always && !t.focus && !t.off && !t.fromTune },
  { id: 'off', label: 'Off', fn: (t) => t.off },
  ...Object.entries(CATEGORIES).map(([k, label]) => ({ id: `c-${k}`, label: `${label}s`, fn: (t: Exercise) => t.category === k })),
];

export function renderTunes(root: HTMLElement): void {
  mount(root, 'ws-library');
}

// The library: tunes or exercises, searched, filtered and sorted (all remembered on this device,
// in ui).
@customElement('ws-library')
export class LibraryView extends View {
  @state() azLetter: string | null = null; // the letter shown big while you're on the A–Z index
  private shown: Item[] = []; // the list as shown (for the index)
  private onIndex = false; // a finger (or the mouse) down on the index
  private atLetter: string | null = null; // the letter last jumped to, this time on the index
  private hideAt = 0; // (a timer: the big letter goes, even if the touch's end never comes)
  private onScroll = () => this.placeIndex();
  private onUp = () => this.offIndex();
  connectedCallback() {
    super.connectedCallback();
    addEventListener('scroll', this.onScroll, { passive: true });
    // (The end of a touch anywhere: an iPhone doesn't always send it to the index itself.)
    addEventListener('pointerup', this.onUp);
    addEventListener('pointercancel', this.onUp);
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    removeEventListener('scroll', this.onScroll);
    removeEventListener('pointerup', this.onUp);
    removeEventListener('pointercancel', this.onUp);
    clearTimeout(this.hideAt);
  }
  render() {
    const exercises = ui.library === 'exercises';
    const kind = exercises ? 'exercise' : 'tune';
    // (Each kind's filters and rows get only that kind: see items.)
    const filters = (exercises ? EXERCISE_FILTERS : FILTERS) as Filter<Item>[];
    const filterKey = exercises ? 'exFilter' : 'filter';
    const filter = ui[filterKey] || 'all';
    const items = store.state.items.filter((t) => t.type === kind);
    const stats = itemStats();
    const q = ui.query.trim().toLowerCase();
    const f = filters.find((x) => x.id === filter) || filters[0];
    const list = items
      .filter((t: Item & { style?: string; category?: string }) => f.fn(t, stats) && (!q || t.name.toLowerCase().includes(q) || (t.style || t.category || '').toLowerCase().includes(q)))
      .sort((a, b) => (SORTS[ui.sort] || SORTS.priority).fn(a, b, stats));
    // How many are focused, next to the Focus filter (more than a day's worth take turns).
    const focused = items.filter((t) => t.focus).length;
    const max = focusPlaces(kind);
    const focusCount = focused ? html` <span class="count ${focused > max ? 'over' : ''}" title=${focused > max ? `${max} a day, taking turns` : ''}>${focused}</span>` : nothing;
    const view = TRANSPOSITIONS[store.state.settings.view];
    const multi = store.state.settings.instruments.length > 1;
    // A change to what's shown, remembered on this device.
    const show = (fn: () => void) => { fn(); saveUi(); this.requestUpdate(); };

    return html`
      <h1 class="sr">Library</h1>
      <div class="screen-top">
        <div class="seg library-seg">${([['tunes', 'Tunes'], ['exercises', 'Exercises']] as const).map(([lib, label]) => html`<button class=${(exercises ? 'exercises' : 'tunes') === lib ? 'on' : ''} data-lib=${lib} @click=${() => show(() => { ui.library = lib; ui.query = ''; })}>${label}</button>`)}</div>
        <button class="icon-btn accent" id="add" aria-label="Add ${exercises ? 'an exercise' : 'a tune'}" @click=${() => (exercises ? openExercise(null) : openItem(null))}>${raw(ICON.plus)}</button>
      </div>
      <div class="searchbar">
        ${raw(ICON.search)}
        <input id="q" type="search" placeholder="Search ${items.length} ${exercises ? 'exercises' : 'tunes'}" .value=${live(ui.query)} autocomplete="off" enterkeyhint="search"
          @input=${(e: Event) => { ui.query = (e.target as HTMLInputElement).value; this.requestUpdate(); }}>
      </div>
      <div class="chips" role="tablist">${filters.map((x) => html`<button class="chip ${filter === x.id ? 'on' : ''}" data-f=${x.id} @click=${() => show(() => { ui[filterKey] = x.id; })}>${x.label}${x.id === 'focus' ? focusCount : nothing}</button>`)}</div>
      <div class="list-head">
        <span id="count">${list.length === items.length ? '' : `${list.length} shown`}</span>
        <button class="transpose ${multi ? '' : 'solo'}" id="transpose" aria-label="Keys shown for ${view.label}${multi ? '. Tap to switch' : ''}" @click=${switchView}>
          <span>Keys in</span><b>${store.state.settings.view === 'c' ? 'Concert' : view.key}</b>${multi ? raw(ICON.swap) : nothing}</button>
        <label class="sort"><span class="sr">Sort</span>
          <select id="sort" @change=${(e: Event) => show(() => { ui.sort = (e.target as HTMLSelectElement).value; })}>${Object.entries(SORTS).map(([k, v]) => html`<option value=${k} ?selected=${ui.sort === k}>${v.label}</option>`)}</select>
        </label>
      </div>
      ${list.length >= AZ_MIN && !q ? this.azIndex(list) : nothing}
      <ul class="list ${list.length >= AZ_MIN && !q ? 'with-az' : ''}" id="tune-list" @click=${(e: Event) => {
        const row = (e.target as HTMLElement).closest<SwipeCard>('.row');
        if (row && !row._swiped) openItem(row.dataset.id!); // (every row has its item's id)
      }}>${list.length
        ? list.map((t) => (t.type === 'exercise' ? exerciseRow(t, stats) : tuneRow(t, stats)))
        : html`<li class="empty">Nothing matches.</li>`}</ul>
    `;
  }
  // The A–Z index down the right edge, like Contacts: tap or slide along it to jump to the first
  // at a letter (or the next letter there's one at). Sorted another way, it sorts A–Z first.
  azIndex(list: Item[]) {
    this.shown = list;
    const have = new Set(list.map((t) => letterOf(t.name)));
    const at = (e: PointerEvent) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      return LETTERS[Math.max(0, Math.min(LETTERS.length - 1, Math.floor(((e.clientY - r.top) / r.height) * LETTERS.length)))];
    };
    return html`
      <nav class="az" id="az" aria-label="Jump to a letter"
        @pointerdown=${(e: PointerEvent) => {
          try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* a touch already gone: the jump still happens */ }
          e.preventDefault(); this.onIndex = true; this.atLetter = null; this.jump(at(e));
        }}
        @pointermove=${(e: PointerEvent) => { if (this.onIndex) this.jump(at(e)); }}
        @lostpointercapture=${() => this.offIndex()}>
        ${LETTERS.map((l) => html`<button class=${have.has(l) ? '' : 'none'} data-az=${l} tabindex="-1" aria-label="Jump to ${l === '#' ? 'numbers' : l}"
          @click=${(e: MouseEvent) => { if (e.detail === 0) { this.atLetter = null; this.jump(l); this.offIndex(); } }}>${l}</button>`)}
      </nav>
      ${this.azLetter ? html`<div class="az-bubble" aria-hidden="true">${this.azLetter}</div>` : nothing}`;
  }
  // Off the index: the big letter goes, a moment later.
  offIndex() {
    this.onIndex = false;
    clearTimeout(this.hideAt);
    this.hideAt = setTimeout(() => { this.azLetter = null; }, 300) as unknown as number;
  }
  async jump(letter: string) {
    // (However the touch goes, the big letter doesn't stay up for long after the last jump.)
    clearTimeout(this.hideAt);
    this.hideAt = setTimeout(() => { this.azLetter = null; }, 1200) as unknown as number;
    this.azLetter = letter;
    if (letter === this.atLetter) return;
    this.atLetter = letter;
    if (ui.sort !== 'name') { ui.sort = 'name'; saveUi(); this.requestUpdate(); await this.updateComplete; }
    const from = LETTERS.indexOf(letter);
    const t = this.shown.find((x) => LETTERS.indexOf(letterOf(x.name)) >= from) ?? this.shown.at(-1);
    const row = t && this.querySelector<HTMLElement>(`#tune-list .row[data-id="${t.id}"]`);
    if (row) scrollTo({ top: row.getBoundingClientRect().top + scrollY - 8 });
  }
  // The index runs from the top of the list (once that's scrolled up, the top of the screen) down to
  // the tab bar, clear of the search and filters above it; but from no lower than a quarter of the
  // way down, so its letters have room on a small phone.
  placeIndex() {
    const az = this.querySelector<HTMLElement>('#az'), list = this.querySelector('#tune-list');
    if (az && list) az.style.setProperty('--az-top', `${Math.max(Math.min(list.getBoundingClientRect().top, innerHeight * 0.25), 0)}px`);
  }

  // Each row swipes right to add it to today's set (rows are reused for other items as the list
  // changes: what's swiped is read as the swipe starts).
  updated() {
    this.placeIndex();
    for (const row of this.querySelectorAll<SwipeCard & { _swipe?: boolean }>('#tune-list .row')) {
      if (row._swipe) continue;
      row._swipe = true;
      attachSwipe(row, () => ({ right: () => this.addToToday(row.dataset.id!) }));
    }
  }
  addToToday(id: Id) {
    const t = store.state.items.find((x) => x.id === id);
    if (!t) return;
    if (inToday(t)) return toast(`${t.name} is already in today’s set`);
    if (t.type === 'exercise' && onlyWithTunes(t)) return pickTune(t, { back: () => this.requestUpdate() }); // (it goes in with a tune)
    perform(cmd.addToToday, { item: id }, { undo: true });
    this.requestUpdate();
  }
}
