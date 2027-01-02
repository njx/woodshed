import { store } from '../store.js';
import { handoff } from '../assistant/memory.js';
import { micReport } from './miclog.js';
import { chat } from '../assistant/history.js';
import { chatLength, clearChat, formatReply } from './assistant.js';
import { dateStr } from '../dates.js';
import { ICON, perform, render, toast } from './shell.js';
import * as cmd from '../commands/index.js';
import { shareFile } from './share.js';
import { customElement } from 'lit/decorators.js';
import { View, html, nothing, live, raw, openSheetView } from './lit.js';

// What the assistant remembers, and its ideas for the app (Settings → Assistant): to read, put
// right, take out, or hand to Claude Code.

export function openMemory(): void {
  openSheetView(document.createElement('ws-memory'), () => render());
}

/** For its row in Settings: “3 notes · 2 ideas”. */
export function memorySummary(): string {
  const n = store.state.memory.length, i = store.state.assistantWishes.length;
  const some = (x: number, what: string) => (x ? [`${x} ${what}${x > 1 ? 's' : ''}`] : []);
  return [...some(n, 'note'), ...some(i, 'idea')].join(' · ') || 'Nothing yet';
}

@customElement('ws-memory')
export class MemorySheet extends View {
  render() {
    const { memory, assistantWishes } = store.state;
    return html`
      <p class="eyebrow">Assistant</p>
      <h2 class="sheet-title">Memory and ideas</h2>
      <section id="memory">
        <h3 class="section-label">What it remembers</h3>
        <p class="fine">Kept from chat to chat. Tell it “remember that…”, or write here. It’s in your backups, and sent to Anthropic with your chats.</p>
        <ul class="memory-list">${memory.map((m) => html`
          <li><textarea rows="2" aria-label="Something it remembers" data-memory=${m.id} .value=${live(m.text)} @change=${(e: Event) => this.edit(m.id, (e.target as HTMLTextAreaElement).value)}></textarea>
            <button class="icon-btn small" data-forget=${m.id} aria-label="Forget this" @click=${() => { perform(cmd.forget, { memory: m.id }); this.requestUpdate(); }}>${raw(ICON.skip)}</button></li>`)}
          <li><textarea rows="2" id="memory-new" aria-label="Something for it to remember" placeholder="Add something for it to remember" @change=${(e: Event) => this.add(e.target as HTMLTextAreaElement)}></textarea></li>
        </ul>
      </section>
      <section id="ideas">
        <h3 class="section-label">Ideas for the app</h3>
        <p class="fine">What it noticed could be better, and what you asked for that it can’t do yet.</p>
        ${assistantWishes.length ? html`<ul class="wishes">${[...assistantWishes].reverse().map((w) => html`
          <li><span>${w.request}<small>${w.idea ? 'Idea' : 'Asked for'}${w.date ? ` · ${w.date}` : ''}</small></span>
            <button class="icon-btn small" aria-label="Take this off the list" data-drop @click=${() => { perform(cmd.removeIdea, { request: w.request }); this.requestUpdate(); }}>${raw(ICON.skip)}</button></li>`)}</ul>` : html`<p class="fine">None yet.</p>`}
      </section>
      ${memory.length || assistantWishes.length ? html`
        <button class="ghost-btn" id="handoff" @click=${() => this.share()}>${raw(ICON.share)}<span>Share with Claude Code</span></button>
        <p class="fine">Both lists as one file, with a log of how the mic has done (not what you said): save it to iCloud Drive or send it to your Mac, and Claude Code can read it there.</p>` : nothing}
      ${chatLength() ? html`
        <h3 class="section-label">The chat</h3>
        <p class="fine">It’s kept on this device, goes on from day to day, and is in your backups.</p>
        ${chat.summary ? html`<details class="chat-summary" id="chat-summary"><summary>Summary of the earlier chat</summary>
          <p class="fine">Each day it’s given the last of the chat word for word, and this for what came before. It can look up the rest. If something should always be in here, tell it.</p>
          <div class="bot-text">${raw(formatReply(chat.summary.text))}</div></details>` : nothing}
        <button class="link-btn" id="chat-clear" @click=${() => this.clearChat()}>Clear the chat</button>` : nothing}`;
  }
  edit(memory: string, text: string) {
    if (text.trim()) perform(cmd.updateMemory, { memory, text });
    else perform(cmd.forget, { memory });
    this.requestUpdate();
  }
  add(field: HTMLTextAreaElement) {
    if (!field.value.trim()) return;
    if (perform(cmd.remember, { text: field.value })) field.value = '';
    this.requestUpdate();
  }
  async clearChat() {
    if (!confirm('Clear everything said in the chat? What it remembers stays.')) return;
    await clearChat();
    this.requestUpdate();
    toast('Chat cleared');
  }
  share() {
    return shareFile(new File([handoff() + micReport()], `woodshed-notes-${dateStr()}.md`, { type: 'text/markdown' }), 'Woodshed notes');
  }
}
