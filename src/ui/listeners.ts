import { hasListenKey, setListenKey } from '../assistant/key.js';
import { DOLLARS_A_MINUTE, ListenError, checkKey, choosePhone, geminiOn, secondsSent } from '../gemini.js';
import { fmtCost } from '../assistant/cost.js';
import { Listening } from './listen.js';
import { ICON, toast } from './shell.js';
import { customElement, state } from 'lit/decorators.js';
import { View, html, nothing, raw, openSheetView, segButtons } from './lit.js';

// Settings → Assistant → Listening: what turns speech to the assistant into text. The phone's own speech
// recognition, or Gemini, with the user's own key.

export const listenSummary = (): string => (geminiOn() ? 'Gemini' : 'The phone’s');

export function openListeners(back?: () => void): void {
  openSheetView(document.createElement('ws-listeners'), back);
}

@customElement('ws-listeners')
export class ListenersSheet extends View {
  @state() trying = false;
  @state() problem = '';
  @state() listening = false;
  @state() working = false;
  private ear = new Listening(() => this.querySelector<HTMLTextAreaElement>('#listen-heard')!, (on) => { this.listening = on; }, () => {});
  disconnectedCallback() {
    super.disconnectedCallback();
    this.ear.stop();
  }
  // Keeps the key only once Google's said it can be used for this.
  async saveKey() {
    const key = this.querySelector<HTMLInputElement>('#listen-key')!.value.trim();
    if (!key || this.trying) return;
    this.trying = true;
    this.problem = '';
    try {
      await checkKey(key);
      await setListenKey(key);
      choosePhone(false);
      toast('Key saved');
    } catch (err) {
      this.problem = err instanceof ListenError ? `That didn’t work: ${err.message}.` : 'Couldn’t save the key on this device.';
    }
    this.trying = false;
  }
  async try() {
    if (this.working) return;
    this.problem = '';
    if (!this.listening) {
      this.querySelector<HTMLTextAreaElement>('#listen-heard')!.value = '';
      return this.ear.start();
    }
    this.working = true;
    const listened = await this.ear.finish();
    this.working = false;
    if (listened && !this.querySelector<HTMLTextAreaElement>('#listen-heard')?.value) this.problem = `${this.ear.problem}.`;
  }
  async removeKey() {
    if (!confirm('Remove the Gemini key from this device?')) return;
    this.ear.stop();
    try { await setListenKey(''); } catch { return toast('Couldn’t remove the key'); }
    this.requestUpdate();
    toast('Key removed');
  }

  render() {
    const problem = this.problem ? html`<p class="chat-error" id="listen-problem">${this.problem}</p>` : nothing;
    return html`
      <p class="eyebrow">Assistant</p>
      <h2 class="sheet-title">Listening</h2>
      ${hasListenKey() ? this.choice(problem) : this.setup(problem)}`;
  }
  private choice(problem: unknown) {
    const minutes = secondsSent() / 60;
    return html`
      <p>What turns your words into text when you talk to the assistant.</p>
      <div class="seg" id="listen-with">${segButtons([['gemini', 'Gemini'], ['phone', 'The phone’s']] as const, geminiOn() ? 'gemini' : 'phone', (v) => { choosePhone(v === 'phone'); this.requestUpdate(); })}</div>
      <p class="fine">With Gemini, your words show once you tap to send. The phone’s shows them as you talk. With Gemini the chat can also go <b>Hands-free</b>: the switch is over its text box.</p>
      <div class="field-label">Try Gemini</div>
      <button class="ghost-btn" id="listen-try" ?disabled=${this.working} @click=${() => this.try()}>${raw(this.listening ? ICON.stop : ICON.mic)}<span>${this.working ? 'One moment…' : this.listening ? 'Done' : 'Say something'}</span></button>
      <label class="field"><textarea id="listen-heard" rows="3" readonly placeholder="What it heard shows here" aria-label="What it heard"></textarea></label>
      ${problem}
      <p class="fine" id="listen-used">${!minutes ? 'Not used yet this month' : minutes < 1 ? 'Less than a minute this month' : `${Math.round(minutes)} minute${Math.round(minutes) > 1 ? 's' : ''} this month, about ${fmtCost(minutes * DOLLARS_A_MINUTE)}`}, on this device. Google’s figures are the official ones.</p>
      <p class="fine">What you say is sent to Google, with the names of tunes you’ve played lately, to listen out for.</p>
      <button class="link-btn" id="listen-remove" @click=${() => this.removeKey()}>Remove the Gemini key</button>`;
  }
  private setup(problem: unknown) {
    return html`
      <p>What you say to the assistant is turned into text by the phone. Google’s Gemini is likely to get more of it right, for about half a cent a minute. It needs a key of its own (not the one for the voice).</p>
      <ol class="steps">
        <li>Open <a href="https://aistudio.google.com/api-keys" target="_blank" rel="noopener">API keys</a> in Google AI Studio and sign in.</li>
        <li>Create an API key. You can pick the project you made for the voice.</li>
        <li>Copy it, and paste it here.</li>
      </ol>
      <label class="field">
        <span class="field-label">Gemini API key</span>
        <input id="listen-key" type="password" autocomplete="off" spellcheck="false">
      </label>
      ${problem}
      <p class="fine">The key is stored only on this device (not in backups). What you say is sent to Google. On a project without billing it’s free up to a point, but Google may use what you say to improve its products.</p>
      <button class="primary-btn" id="listen-save" ?disabled=${this.trying} @click=${() => this.saveKey()}>${this.trying ? 'Checking it…' : 'Save'}</button>`;
  }
}
