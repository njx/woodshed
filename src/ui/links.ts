import { irealUrl, irealName } from '../listen.js';
import { linkName, linkSite, readLink } from '../links.js';
import { ICON, perform, toast } from './shell.js';
import * as cmd from '../commands/index.js';
import { customElement, property, state } from 'lit/decorators.js';
import { View, html, nothing, raw } from './lit.js';
import type { Item } from '../types.js';

// In a tune's or exercise's details: what to play along with. A tune's search in iReal Pro, and
// the links you've put on it (see links.ts).
@customElement('ws-links')
export class Links extends View {
  @property({ attribute: false }) item!: Item;
  @state() adding = false;

  // (iReal Pro's link has no target: it opens the app, and a new page would be left empty.)
  row(url: string, name: unknown, small: string, remove?: () => void) {
    return html`<li>
      <a href=${url} target=${/^http/i.test(url) ? '_blank' : nothing} rel="noopener">
        <span class="rec-play">${raw(ICON.play)}</span>
        <span class="rec-text"><b>${name}</b><small>${small}</small></span>
        <span class="rec-out">${raw(ICON.out)}</span>
      </a>
      ${remove ? html`<button class="rec-remove" aria-label="Remove this link" @click=${remove}>${raw(ICON.skip)}</button>` : nothing}
    </li>`;
  }
  render() {
    const t = this.item, links = t.links || [];
    return html`
      <div class="field-label row-label"><span>Play along</span><button class="link-btn" id="link-add-toggle" aria-expanded=${String(this.adding)} @click=${() => this.toggle()}>${raw(ICON.plus)}Add a link</button></div>
      ${t.type === 'tune' || links.length ? html`<ul class="recordings links">
        ${t.type === 'tune' ? this.row(irealUrl(t), 'iReal Pro', `Search for ${irealName(t)}`) : nothing}
        ${links.map((l) => this.row(l.url, l.name, linkSite(l.url), () => { perform(cmd.removeLink, { item: t.id, name: l.name }); this.requestUpdate(); }))}
      </ul>` : this.adding ? nothing : html`<p class="fine">Links to backing tracks, videos or lessons for it go here.</p>`}
      ${this.adding ? html`<form class="link-form" id="link-form" @submit=${(e: Event) => this.add(e)}>
        <input name="url" placeholder="Paste a link" aria-label="Link" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" @input=${(e: Event) => this.suggest(e.target as HTMLInputElement)}>
        <input name="name" placeholder="Name (optional)" aria-label="Name" maxlength="100" autocomplete="off">
        <button class="pill-btn" type="submit">Add</button>
      </form>
      <p class="fine">A Dropbox file’s share link (in Dropbox: Share, then Copy link), a video, a lesson…</p>` : nothing}`;
  }
  async toggle() {
    this.adding = !this.adding;
    await this.updateComplete;
    this.querySelector<HTMLInputElement>('#link-form [name=url]')?.focus();
  }
  // The name it'll get if it isn't given one shows as it's pasted.
  suggest(el: HTMLInputElement) {
    const url = readLink(el.value);
    this.querySelector<HTMLInputElement>('#link-form [name=name]')!.placeholder = url ? linkName(url) : 'Name (optional)';
  }
  add(e: Event) {
    e.preventDefault();
    const field = (n: string) => ((e.target as HTMLFormElement).elements.namedItem(n) as HTMLInputElement).value.trim();
    if (!field('url')) return toast('Paste a link first');
    if (!perform(cmd.addLink, { item: this.item.id, url: field('url'), name: field('name') || undefined })) return;
    this.adding = false;
  }
}
