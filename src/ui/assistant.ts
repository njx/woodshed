import { esc } from '../util.js';
import { itemById } from '../practice.js';
import { send, newConversation, goesOn, describeError } from '../assistant/agent.js';
import { bothSummaries, carried, chat, joined, type Said, type Summary } from '../assistant/history.js';
import { sumUp } from '../assistant/summary.js';
import { keepChat, loadChat } from '../assistant/chatstore.js';
import { dateStr, niceDate, addDays, today as practiceDay } from '../dates.js';
import { getApiKey, setApiKey, hasKey, getVoiceKey, getListenKey } from '../assistant/key.js';
import { fmtCost, getUsage, summarize } from '../assistant/cost.js';
import { canUndo, undo as undoChanges, CommandError, type UndoEntry } from '../commands/index.js';
import { Dictation, canDictate } from './dictation.js';
import { Listening, canListen } from './listen.js';
import { HandsFree, type Heard } from './handsfree.js';
import { keepAwake } from '../keepawake.js';
import { Speech, canSpeak, primeSpeech } from '../voice.js';
import { metronome } from '../metronome.js';
import { drone } from '../drone.js';
import { tuner } from '../tuning.js';
import { stopPlayback } from './notation.js';
import { stopSlow } from '../slow.js';
import { $, ICON, render, toast, offerUndo, isWide, closeSheet } from './shell.js';
import { looking } from './looking.js';
import { customElement, state } from 'lit/decorators.js';
import { View, html, nothing, raw, openSheetView } from './lit.js';
import type { AssistantError, Stop, TurnChanges } from '../assistant/agent.js';
import type { Confirm } from '../assistant/tools.js';

// Chat with the practice assistant. It goes on from day to day (see assistant/history.ts).
let conv = newConversation();
// A message or a reply in the chat (see AssistantSheet.entry).
interface Entry extends Said {
  tools?: string[];
  pending?: boolean;
  undo?: UndoEntry | null; // its changes, as one undo (see commands/core.ts)
  confirms?: (Confirm & { done?: boolean })[]; // changes waiting for a tap (deleting something with history)
  stop?: Stop;
  error?: string;
}
let transcript: Entry[] = []; // what's shown: { role, text, tools, changes, undo, undone, error, stop }
// Kept as it goes: whole, it's the conversation as the API has it; otherwise a reply's on its way.
const keep = (whole: boolean) => {
  const plain = transcript.map(({ role, text, at, changes, undone, tools, stop, error, pending }) => ({ role, text, at, changes, undone, tools, stop, error: pending ? 'Cut off when the app closed.' : error }));
  return keepChat(plain, whole ? conv : null);
};
// The chat so far, read back as the app starts.
const loaded = loadChat().then(({ entries, conv: was }) => {
  transcript = entries as Entry[];
  if (was) conv = was;
  document.querySelector<AssistantSheet>('ws-assistant')?.requestUpdate();
});
let pendingNote: string | null = null; // told to the assistant with the next message (e.g. "I undid your changes")

const SHOWN = 40; // of the latest, until they ask for more
const dayOf = (at: number) => practiceDay(new Date(at)); // (a late night goes with the day before)
function dayName(d: string): string {
  const today = dateStr();
  return d === today ? 'Today' : d === addDays(today, -1) ? 'Yesterday' : niceDate(d, { weekday: 'short', month: 'short', day: 'numeric' });
}

const SUGGESTIONS = [
  'What should I work on now?',
  'What have I stopped doing?',
  'Build me a set for tonight',
  'Go over my notes and ask me what’s unclear',
  'What should I ask my teacher about?',
];

// (input: the tool's input as Claude sent it, untyped here.)
const TOOL_LABELS: Record<string, (input: any) => string> = {
  get_today: () => 'Checked today’s set',
  search_library: () => 'Searched your library',
  pick_at_random: (i) => (i.from?.length > 1 ? `Drew from ${i.from.length} at random` : 'Drew at random'),
  get_item: (i) => `Looked at ${itemById(i.item)?.name || 'an item'}`,
  get_practice_stats: () => 'Checked your practice stats',
  get_history: () => 'Looked back over your practice',
  get_diary: () => 'Read your diary',
  get_earlier_chat: () => 'Looked back over our chat',
  get_wrap_up: () => 'Looked at today’s wrap-up',
  report_unsupported: () => 'Noted a request for later',
  suggest_improvement: () => 'Noted an idea for the app',
};

// Minimal, safe formatting for replies: paragraphs, "- " lists, **bold**, *italic*. (The text is
// escaped first: the only markup is what's added here.)
export function formatReply(text: string) {
  const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  const blocks: string[] = [];
  let list: string[] | null = null;
  for (const line of text.split('\n')) {
    const m = /^\s*(?:[-•*]|\d+[.)])\s+(.*)$/.exec(line);
    if (m) {
      (list ||= []).push(`<li>${inline(m[1])}</li>`);
      continue;
    }
    if (list) { blocks.push(`<ul>${list.join('')}</ul>`); list = null; }
    if (line.trim()) blocks.push(`<p>${inline(line)}</p>`);
  }
  if (list) blocks.push(`<ul>${list.join('')}</ul>`);
  return blocks.join('');
}

// Whether replies to what's said are read aloud (the speaker button): remembered on this device.
const ALOUD_KEY = 'woodshed.aloud';
let aloud = true;
try { aloud = localStorage.getItem(ALOUD_KEY) !== 'off'; } catch { /* (on) */ }

// Whether tapping the mic starts a hands-free chat (see converse): remembered on this device.
const HANDS_KEY = 'woodshed.handsfree';
let handsFree = false;
try { handsFree = localStorage.getItem(HANDS_KEY) === 'on'; } catch { /* (off) */ }
// Said on its own, it ends one.
const FAREWELL = /^(ok(ay)?,? )?(stop|stop listening|that[’']?s (all|it)( for now)?|never ?mind|good ?bye|bye|(no,? )?(thanks|thank you)(,? that[’']?s (all|it))?|i[’']?m done)[.!]?$/i;

getApiKey().catch(() => {}); // (so hasKey knows by the first tap)
getVoiceKey().catch(() => {});
getListenKey().catch(() => {});
// Whether they can talk to it at all.
const canTalk = () => canDictate || canListen();

/** Everything said, taken off this device (Settings → Assistant → Memory and ideas). */
export async function clearChat(): Promise<void> {
  await loaded;
  transcript = [];
  chat.summary = null;
  conv = newConversation();
  await keep(true);
  document.querySelector<AssistantSheet>('ws-assistant')?.requestUpdate();
}
/** What was said in a backup, put in with what's here (none of which goes). */
export async function addToChat(said: Said[], summary: Summary | null): Promise<void> {
  await loaded;
  if (!said.length) return;
  chat.summary = bothSummaries(chat.summary, summary);
  transcript = joined(transcript, said) as Entry[];
  conv = newConversation(); // (the next message starts from the last of it)
  await keep(true);
  document.querySelector<AssistantSheet>('ws-assistant')?.requestUpdate();
}
export const chatLength = (): number => transcript.filter((e) => e.role !== 'new').length;

// talk: listening straight away (the Talk button).
export async function openAssistant({ talk = false, at = looking() } = {}) {
  if (!hasKey() && !(await getApiKey())) { at.leave(); return openKeySetup(() => openAssistant({ at })); }
  if (isWide()) return openBeside(talk, at.back);
  at.leave();
  const el = document.createElement('ws-assistant') as AssistantSheet;
  el.looking = at.text;
  openSheetView(el, () => { el.closed(); at.back(); });
  if (talk && canTalk()) el.updateComplete.then(() => el.talk());
}

// On a wide screen the chat has a column of its own, beside whatever else is open.
function openBeside(talk: boolean, back: () => void) {
  if (document.querySelector('#sheet-root.open ws-key-setup')) { closeSheet(); back(); } // (come from there)
  const dock = $('#chat-dock');
  let el = dock.querySelector<AssistantSheet>('ws-assistant');
  if (!el) {
    dock.innerHTML = `<button class="sheet-x" aria-label="Close the assistant">${ICON.skip}</button><div class="sheet-body"></div>`;
    $('.sheet-x', dock).onclick = closeBeside;
    el = document.createElement('ws-assistant') as AssistantSheet;
    $('.sheet-body', dock).append(el);
    dock.classList.add('open');
    $('#rail-ask').setAttribute('aria-pressed', 'true');
  }
  const chat = el;
  chat.updateComplete.then(() => { if (talk && canTalk()) chat.talk(); else chat.input.focus(); });
}
/** Closes that column. False if it wasn't open. */
export function closeBeside(): boolean {
  const dock = $('#chat-dock');
  const el = dock.querySelector<AssistantSheet>('ws-assistant');
  if (!el) return false;
  dock.classList.remove('open');
  dock.replaceChildren();
  $('#rail-ask').setAttribute('aria-pressed', 'false');
  el.closed();
  return true;
}

// Typed, or said: a tap on the mic listens, the next sends what was heard, and the reply is read
// aloud. It only listens between those two taps; or, hands-free, from the first tap until it's ended, one
// turn after another: it sends what's said once they stop talking, and listens again after the reply.

@customElement('ws-assistant')
export class AssistantSheet extends View {
  @state() busy = false;
  @state() listening = false;
  @state() finishing = false; // the last words are coming in
  @state() unsent = ''; // why what they said couldn't be made out: it's still there to try again
  @state() shown = SHOWN;
  @state() spent = 0; // what the assistant has cost today, in every chat
  looking = ''; // what was on screen when it was opened
  private gone = false;
  private controller: AbortController | null = null;
  // What's listening: the phone's speech recognition, or Gemini, as chosen when each try starts.
  private dictation: Dictation | Listening = this.ear();
  private ear(): Dictation | Listening {
    const field = () => this.input, changed = (on: boolean) => { this.listening = on; }, heard = () => this.fit();
    return canListen() ? new Listening(field, changed, heard) : new Dictation(field, changed, heard, true);
  }
  @state() private hands: HandsFree | null = null; // a hands-free chat going on
  private blanks = 0; // turns in a row it made nothing of
  private nextTimer: ReturnType<typeof setTimeout> | undefined;
  private speech = new Speech(() => { this.requestUpdate(); this.next(); }, () => toast('Couldn’t read that aloud — tap Listen under the reply'),
    (why) => { if (!this.told) toast(`Using the phone’s voice: ${why}`); this.told = true; });
  private told = false; // (that Google's voice isn't working: said once)
  private onHide = () => { if (document.visibilityState === 'hidden') { this.endHands(); this.dictation.stop(); this.speech.stop(); } };

  get input() { return this.querySelector<HTMLTextAreaElement>('#chat-text')!; }
  connectedCallback() {
    super.connectedCallback();
    document.addEventListener('visibilitychange', this.onHide);
    this.addUp();
  }
  private addUp() { getUsage().then((u) => { this.spent = summarize(u).today; }).catch(() => {}); }
  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('visibilitychange', this.onHide);
  }
  closed() {
    this.gone = true;
    this.controller?.abort();
    this.endHands();
    this.dictation.stop();
    this.speech.stop();
    this.stayAwake();
    render();
  }
  private get beside() { return !!this.closest('#chat-dock'); }
  // The newest at the bottom, in view. (Beside the screen it's redrawn as that changes too: if it's
  // been scrolled back to read, it's left there.)
  private follow = true;
  willUpdate() {
    const body = this.closest('.sheet-body');
    this.follow = !this.beside || !this.hasUpdated || !body || body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  }
  private awake: (() => void) | null = null;
  // The screen stays on while they're being listened to or read to, or are waiting for it (locking stops the mic).
  private stayAwake() {
    const need = !this.gone && (!!this.hands || this.listening || this.finishing || this.busy || this.speech.speaking);
    if (need) this.awake ||= keepAwake();
    else { this.awake?.(); this.awake = null; }
  }
  updated() {
    this.stayAwake();
    const body = this.closest('.sheet-body');
    if (body && this.follow) body.scrollTop = body.scrollHeight;
  }

  render() {
    return html`
      <div class="chat">
        <div class="chat-head">
          <p class="eyebrow">Assistant <span class="chat-cost" id="chat-cost">${this.spent ? `· ${fmtCost(this.spent)} today` : ''}</span></p>
          <span class="chat-tools">
            ${canSpeak && canTalk() ? html`<button class="icon-btn small" id="chat-aloud" aria-label="Read replies aloud when I talk" aria-pressed=${aloud ? 'true' : 'false'} @click=${() => this.toggleAloud()}>${raw(aloud ? ICON.speaker : ICON.muted)}</button>` : nothing}
            <button class="link-btn" id="chat-new" @click=${() => this.newChat()}>New chat</button>
          </span>
        </div>
        <div class="chat-log" id="chat-log">
          ${transcript.length > this.shown ? html`<button class="link-btn chat-more" id="chat-more" @click=${() => this.more()}>Earlier</button>` : nothing}
          ${transcript.map((e, i) => (i < transcript.length - this.shown ? nothing : html`${this.day(i)}${this.entry(e, i)}`))}
          ${transcript.length && transcript[transcript.length - 1].role !== 'new' ? nothing : html`<div class="chat-empty">
              <p>Ask me to plan or change today’s practice, find tunes, look at your progress, or answer music questions.</p>
              <div class="chips wrap">${SUGGESTIONS.map((x) => html`<button class="chip" data-suggest=${x} @click=${() => this.submit(x)}>${x}</button>`)}</div>
            </div>`}</div>
        <form class="chat-input" id="chat-form" @submit=${(e: Event) => { e.preventDefault(); if (this.busy) this.halt(); else if (this.listening) this.talk(); else this.submit(this.input.value); }}>
          ${this.voiceStatus()}
          <textarea id="chat-text" rows="1" placeholder="Ask about your practice…" enterkeyhint="send" @pointerdown=${() => this.typing()} @input=${() => { this.typing(); this.fit(); }}
            @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.querySelector<HTMLFormElement>('#chat-form')!.requestSubmit(); } }}></textarea>
          ${canTalk() ? html`<button type="button" class="chat-mic ${this.listening ? 'on' : ''}" id="chat-mic" aria-label=${this.listening ? 'Send what I said' : this.hands ? 'Interrupt, and talk' : 'Talk'} ?disabled=${this.busy} @click=${() => this.talk()}>${raw(this.listening ? ICON.send : ICON.mic)}</button>` : nothing}
          <button type="submit" class="chat-send" id="chat-send" aria-label=${this.busy ? 'Stop' : 'Send'}>${raw(this.busy ? ICON.stop : ICON.send)}</button>
        </form>
      </div>`;
  }
  // A day's heading, over the first thing said on it.
  day(i: number) {
    const d = dayOf(transcript[i].at), first = i === Math.max(0, transcript.length - this.shown);
    if (first ? d === dateStr() : dayOf(transcript[i - 1].at) === d) return nothing;
    return html`<p class="chat-day"><span>${dayName(d)}</span></p>`;
  }
  // More of what was said before, with what was in view staying where it is.
  async more() {
    const body = this.closest('.sheet-body'), below = body ? body.scrollHeight - body.scrollTop : 0;
    this.shown += SHOWN * 2;
    this.follow = false;
    await this.updateComplete;
    if (body) body.scrollTop = body.scrollHeight - below;
  }
  entry(e: Entry, i: number) {
    if (e.role === 'new') return html`<p class="chat-day" data-new><span>New chat</span></p>`;
    if (e.role === 'user') return html`<div class="msg user"><p>${e.text}</p></div>`;
    // Undo is offered for the latest changes only, and only while nothing else has changed since.
    const undoable = !e.undone && canUndo(e.undo);
    return html`
      <div class="msg bot">
        ${e.tools?.length ? html`<div class="tool-lines">${e.tools.map((t) => html`<span>${t}</span>`)}</div>` : nothing}
        ${e.text ? html`<div class="bot-text">${raw(formatReply(e.text))}</div>` : e.pending ? html`<div class="typing"><i></i><i></i><i></i></div>` : nothing}
        ${e.changes?.length ? html`
          <div class="changes ${e.undone ? 'undone' : ''}">
            <ul>${e.changes.map((c) => html`<li>${c}</li>`)}</ul>
            ${e.undone ? html`<span class="fine">Undone</span>` : undoable ? html`<button class="pill-btn" data-undo=${i} @click=${() => this.undo(i)}>Undo</button>` : nothing}
          </div>` : nothing}
        ${e.confirms?.length ? html`<div class="confirms">${e.confirms.map((c, j) => html`
          <div class="confirm"><span>${c.question}</span>${c.done ? html`<span class="fine">Done</span>`
            : html`<button class="pill-btn danger" data-confirm=${`${i}:${j}`} ?disabled=${this.busy} @click=${() => this.confirm(e, j)}>Yes</button>`}</div>`)}</div>` : nothing}
        ${e.error ? html`<p class="chat-error">${e.error}</p>` : nothing}
        ${e.stop === 'refusal' ? html`<p class="chat-error">The assistant couldn’t help with that one.</p>` : nothing}
        ${e.stop === 'too_many_steps' ? html`<p class="fine">That took a lot of steps, so I stopped. Ask me to carry on if needed.</p>` : nothing}
        ${canSpeak && e.text && !e.pending ? html`<p class="msg-foot"><button class="msg-listen" data-listen=${i} @click=${() => this.speech.replay(e.text)}>Listen</button></p>` : nothing}
      </div>`;
  }
  fit() {
    const input = this.input;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  }
  // What the mic or the voice is doing, over the text box; with nothing going on, the hands-free switch.
  voiceStatus() {
    const link = (id: string, label: string, fn: () => void) => html`<button type="button" class="link-btn" id=${id} @click=${fn}>${label}</button>`;
    const row = (text: unknown, links: unknown = nothing) => html`<p class="chat-status" id="chat-status" role="status">${text}<span class="cs-links">${links}</span></p>`;
    const end = this.hands ? link('chat-end', 'End', () => this.endHands()) : nothing;
    if (this.finishing) return row('Making out what you said…', end);
    if (this.listening) return row(this.hands ? 'Listening — just talk' : 'Listening — tap the arrow to send', end);
    if (this.speech.speaking) return row('Speaking', html`${link('chat-hush', this.hands ? 'Interrupt' : 'Stop', () => this.speech.stop())}${end}`);
    if (this.hands) return row(this.busy ? 'Thinking…' : 'One moment…', end);
    if (this.unsent) return row(this.unsent, link('chat-again', 'Try again', () => this.sayAgain()));
    if (!canListen()) return nothing;
    return html`<label class="chat-status chat-hands"><input type="checkbox" id="chat-hands" .checked=${handsFree} @change=${(e: Event) => this.setHands((e.target as HTMLInputElement).checked)}> Hands-free</label>`;
  }
  newChat() {
    if (this.busy) return;
    this.speech.stop();
    if (!transcript.length || transcript[transcript.length - 1].role === 'new') return;
    conv = newConversation();
    transcript.push({ role: 'new', text: '', at: Date.now() });
    pendingNote = null;
    keep(true);
    this.sumUp();
    this.requestUpdate();
  }
  // The older part of the chat, summed up once there's enough of it (not waited for).
  private sumUp() { sumUp(() => keep(!this.busy)).then(() => this.addUp()); }

  undo(i: number) {
    const e = transcript[i];
    if (!e?.undo || this.busy) return;
    if (!undoChanges(e.undo)) { this.requestUpdate(); return toast('Can’t undo — other things have changed since'); }
    e.undone = true;
    keep(true);
    pendingNote = 'I undid the changes you just made.';
    render();
    this.requestUpdate();
    toast('Changes undone');
  }

  // A change the assistant asked for, confirmed: done (with its own undo, in the toast).
  confirm(e: Entry, j: number) {
    const c = e.confirms![j];
    if (this.busy || c.done) return; // (not while a turn's changes are being gathered into one undo)
    try {
      const done = c.run();
      c.done = true;
      pendingNote = `I confirmed: ${c.question}`;
      render();
      offerUndo(done);
    } catch (err) {
      toast(err instanceof CommandError ? err.message : 'Couldn’t do that');
    }
    this.requestUpdate();
  }

  async submit(text: string, spoken = false) {
    text = text.trim();
    if (!text || this.busy) return;
    this.unsent = '';
    this.dictation.stop();
    this.speech.stop();
    this.input.value = '';
    this.fit();
    this.busy = true;
    await loaded;
    if (!goesOn(conv)) conv = newConversation(carried());
    transcript.push({ role: 'user', text, at: Date.now() });
    const reply: Entry & { tools: string[] } = { role: 'bot', text: '', tools: [], pending: true, at: Date.now() };
    transcript.push(reply);
    this.requestUpdate();
    keep(false);
    this.controller = new AbortController();
    const finishTurn = (r: TurnChanges | undefined) => {
      reply.changes = r?.changes || [];
      reply.undo = r?.undo;
      reply.confirms = r?.confirms;
      if (r?.undo) render(); // refresh the screen behind the chat
    };
    const message = pendingNote ? `(${pendingNote})\n\n${text}` : text;
    pendingNote = null;
    const read = spoken && aloud && canSpeak;
    if (read) this.speech.begin();
    let stepAt = 0; // where this step's text starts in the reply
    try {
      const result = await send(conv, message, {
        signal: this.controller.signal,
        looking: this.beside ? looking().text : this.looking, // (beside: what's on screen now)
        spoken: spoken ? { aloud: read } : undefined,
        onText: (d) => { reply.text += d; if (read && !this.halted()) this.speech.read(reply.text); this.requestUpdate(); },
        onStep: () => { if (reply.text && !reply.text.endsWith('\n')) reply.text += '\n\n'; stepAt = reply.text.length; },
        onRetry: () => { reply.text = reply.text.slice(0, stepAt); this.requestUpdate(); },
        onTool: ({ name, input: args, write }) => {
          if (!write && TOOL_LABELS[name]) {
            const label = TOOL_LABELS[name](args);
            if (!reply.tools.includes(label)) reply.tools.push(label);
            this.requestUpdate();
          }
        },
      });
      reply.stop = result.stop;
      if (read && !this.halted()) this.speech.read(reply.text, true);
      finishTurn(result);
    } catch (err) {
      finishTurn((err as AssistantError)?.partial); // changes made before the error still get listed, with Undo
      reply.error = await describeError(err);
      if ((err as AssistantError)?.code === 'no_key') return openKeySetup(() => openAssistant());
    } finally {
      reply.pending = false;
      keep(true);
      this.busy = false;
      this.controller = null;
      this.addUp();
      if (reply.error) this.endHands();
      else this.sumUp();
      this.next();
      this.requestUpdate();
    }
  }

  // Stop a reply that's on its way.
  halt() {
    this.controller?.abort();
    this.speech.stop();
  }
  private halted() { return this.gone || !!this.controller?.signal.aborted; }

  // The mic: listens, then (tapped again) sends what it heard. (See dictation.ts: on an iPhone it
  // can get stuck, and then gives up.)
  async talk() {
    if (this.busy || this.finishing) return;
    if (this.hands) return this.listening ? this.heardAll() : this.listenOn();
    if (handsFree && canListen() && !this.listening) return this.converse();
    if (!this.listening) {
      this.hush();
      this.dictation = this.ear();
      return this.dictation.start();
    }
    this.finishing = true;
    const finished = this.dictation.finish();
    if (aloud) primeSpeech(); // (in the tap itself)
    const listened = await finished;
    this.finishing = false;
    if (this.gone || !listened) return;
    this.said();
  }
  // Nothing else to be heard, or using the mic.
  private hush() {
    this.speech.stop();
    metronome.stop();
    drone.stop();
    tuner.stop();
    stopPlayback();
    stopSlow();
    this.unsent = '';
    this.dictation.stop();
  }

  // ---------- Hands-free ----------
  setHands(on: boolean) {
    handsFree = on;
    try { localStorage.setItem(HANDS_KEY, on ? 'on' : 'off'); } catch { /* (for now, then) */ }
    if (on) toast('Tap the mic once, then just talk');
    this.requestUpdate();
  }
  private typing() {
    this.endHands();
    this.dictation.stop();
  }
  // Starts one (from the tap on the mic).
  private async converse() {
    this.hush();
    if (aloud) primeSpeech();
    const h = (this.hands = new HandsFree((what) => {
      if (this.hands !== h) return;
      if (what === 'done') return this.heardAll();
      this.dictation.stop(({ playing: 'heard playing', idle: 'gave up waiting', lost: 'mic stopped' } as const)[what as Exclude<Heard, 'done'>]);
      this.endHands(what === 'playing' ? 'Heard you playing, so I’ve stopped listening' : what === 'lost' ? 'The microphone stopped. Tap the mic to go on' : 'Stopped listening. Tap the mic to go on');
    }));
    this.blanks = 0;
    try { await h.open(); } catch (err) {
      if (this.hands === h) this.endHands((err as Error).name === 'NotAllowedError' ? 'The microphone isn’t allowed. Allow it, or type instead' : 'Couldn’t use the microphone — try again, or type instead');
      return;
    }
    if (this.hands === h) this.listenOn();
  }
  private listenOn() {
    const h = this.hands;
    if (!h) return;
    clearTimeout(this.nextTimer);
    this.hush();
    clearTimeout(this.nextTimer); // (hushing the voice asks for the next turn: this is it)
    (this.dictation = new Listening(() => this.input, (on) => { this.listening = on; }, () => this.fit())).start(h);
  }
  // They've stopped talking (or tapped to send): what they said is sent.
  private async heardAll() {
    const h = this.hands!, d = this.dictation as Listening, field = this.input;
    this.finishing = true;
    const listened = await d.finish();
    this.finishing = false;
    if (this.gone || this.hands !== h || !listened) return;
    const said = field.value.trim();
    if (FAREWELL.test(said)) { field.value = ''; this.fit(); return this.endHands('Stopped listening'); }
    if (said) { this.blanks = 0; return this.submit(said, true); }
    if (d.failed) { this.endHands(); return this.said(); }
    if (++this.blanks > 2) return this.endHands('Couldn’t make out anything said. Tap the mic to go on');
    this.next();
  }
  // Their turn again, once the reply's done and read.
  private next() {
    if (!this.hands) return;
    clearTimeout(this.nextTimer);
    this.nextTimer = setTimeout(() => {
      if (this.hands && !this.gone && !this.busy && !this.finishing && !this.listening && !this.speech.speaking) this.listenOn();
    }, 300);
  }
  private endHands(why?: string) {
    const h = this.hands;
    if (!h) return;
    clearTimeout(this.nextTimer);
    this.hands = null;
    h.close();
    if (this.listening || this.finishing) this.dictation.stop(); // (otherwise it may hold what didn't get through)
    this.speech.stop();
    if (why) toast(why);
  }

  // What was said, sent; or why there's nothing (a recording that didn't get through can go again).
  private said() {
    const d = this.dictation;
    if (this.input.value.trim()) return this.submit(this.input.value, true);
    if (d instanceof Listening && d.canRetry) { this.unsent = d.problem; return; }
    toast(d.problem);
  }
  async sayAgain() {
    const d = this.dictation;
    if (!(d instanceof Listening) || this.busy || this.finishing || this.listening) return;
    this.unsent = '';
    this.finishing = true;
    const sent = await d.again();
    this.finishing = false;
    if (!this.gone && sent) this.said();
  }
  toggleAloud() {
    aloud = !aloud;
    try { localStorage.setItem(ALOUD_KEY, aloud ? 'on' : 'off'); } catch { /* (for now, then) */ }
    if (!aloud) this.speech.stop();
    toast(aloud ? 'Replies are read aloud when you talk' : 'Replies are shown, not read aloud');
    this.requestUpdate();
  }
}

// First-run setup: the assistant uses the user's own Anthropic API key.
export function openKeySetup(then?: () => void): void {
  const el = document.createElement('ws-key-setup') as KeySetup;
  el.then = then;
  openSheetView(el);
}

@customElement('ws-key-setup')
export class KeySetup extends View {
  then: (() => void) | undefined;
  async saveKey() {
    const v = this.querySelector<HTMLInputElement>('#key-input')!.value.trim();
    if (!v.startsWith('sk-')) return toast('That doesn’t look like an Anthropic API key');
    try { await setApiKey(v); } catch { return toast('Couldn’t save the key on this device'); }
    toast('Key saved');
    this.then?.();
  }
  render() {
    return html`
      <p class="eyebrow">Assistant</p>
      <h2 class="sheet-title">Connect your Anthropic API key</h2>
      <p>The assistant is Claude, running with your own API key. You pay Anthropic directly for what you use — usually a few cents per conversation. This is separate from any Claude Pro or Max subscription, which doesn’t cover API use. The app shows what it’s cost today.</p>
      <ol class="steps">
        <li>Go to <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>, sign in, and add some credit under Billing.</li>
        <li>Create an API key and copy it.</li>
        <li>Paste it here.</li>
      </ol>
      <label class="field">
        <span class="field-label">API key</span>
        <input id="key-input" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…">
      </label>
      <p class="fine">The key is stored only on this device (not in backups). When you use the assistant, your question and the relevant practice data are sent to Anthropic.</p>
      <button class="primary-btn" id="key-save" @click=${() => this.saveKey()}>Save key</button>
    `;
  }
}
