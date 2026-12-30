import { hasVoiceKey, setVoiceKey } from '../assistant/key.js';
import { GoogleSpeech, VOICES, PACES, FREE, VoiceError, charsUsed, choosePace, chooseVoice, chosenPace, chosenVoice, keySite, synthesize, usedUp, wakeAudio, type GoogleVoice } from '../googlevoice.js';
import { toast } from './shell.js';
import { customElement, state } from 'lit/decorators.js';
import { View, html, nothing, openSheetView, segButtons } from './lit.js';

// Settings → Assistant → Voice: what reads the assistant's replies. The phone's own voice, or one of
// Google's, with the user's own key.

const SAMPLE = 'How about Autumn Leaves in G minor today? You’ve been getting better at the bridge.';

export const voiceSummary = (): string => (hasVoiceKey() && chosenVoice() ? `Google, ${chosenVoice()}` : 'The phone’s');

export function openVoice(back?: () => void): void {
  openSheetView(document.createElement('ws-voices'), back);
}

@customElement('ws-voices')
export class VoicesSheet extends View {
  @state() trying = false;
  @state() problem = '';
  private sample: GoogleSpeech | null = null;
  disconnectedCallback() {
    super.disconnectedCallback();
    this.sample?.stop();
  }

  // Keeps the key only once it's worked.
  async saveKey() {
    const key = this.querySelector<HTMLInputElement>('#voice-key')!.value.trim();
    if (!key || this.trying) return;
    wakeAudio(); // (in the tap itself)
    this.trying = true;
    this.problem = '';
    try {
      await synthesize('Hello.', { key });
      await setVoiceKey(key);
      if (!chosenVoice()) chooseVoice('Kore');
      this.play();
    } catch (err) {
      this.problem = err instanceof VoiceError ? `That didn’t work: ${err.message}. A key you’ve just made or changed can take a few minutes.` : 'Couldn’t save the key on this device.';
    }
    this.trying = false;
  }
  choose(voice: GoogleVoice | null) {
    chooseVoice(voice);
    this.requestUpdate();
    wakeAudio();
    this.play();
  }
  private play() {
    this.sample?.stop();
    this.problem = '';
    if (!this.isConnected || !chosenVoice() || usedUp()) return;
    this.sample = new GoogleSpeech(() => {}, (_, why) => { this.problem = why ? `Couldn’t play it: ${why}.` : 'Couldn’t play it.'; });
    this.sample.say(SAMPLE);
  }
  async removeKey() {
    if (!confirm('Remove the Google key from this device?')) return;
    this.sample?.stop();
    try { await setVoiceKey(''); } catch { return toast('Couldn’t remove the key'); }
    this.problem = '';
    this.requestUpdate();
    toast('Key removed');
  }

  render() {
    const problem = this.problem ? html`<p class="chat-error" id="voice-problem">${this.problem}</p>` : nothing;
    return html`
      <p class="eyebrow">Assistant</p>
      <h2 class="sheet-title">Voice</h2>
      ${hasVoiceKey() ? this.voices(problem) : this.setup(problem)}`;
  }
  private voices(problem: unknown) {
    const now = chosenVoice(), chip = (v: GoogleVoice | null, label: unknown) => html`<button class="chip ${now === v ? 'on' : ''}" data-voice=${v ?? 'phone'} aria-pressed=${String(now === v)} @click=${() => this.choose(v)}>${label}</button>`;
    return html`
      <p>Tap one to hear it. It’s then the one that reads replies.</p>
      <div class="field-label">Google</div>
      <div class="chips wrap">${(Object.keys(VOICES) as GoogleVoice[]).map((v) => chip(v, html`${v} <small>${VOICES[v]}</small>`))}</div>
      <div class="setting"><div><b>Pace</b></div>
        <div class="seg" id="voice-pace">${segButtons(PACES, chosenPace(), (p) => { choosePace(p); this.requestUpdate(); wakeAudio(); this.play(); })}</div></div>
      <div class="field-label">On this device</div>
      <div class="chips wrap">${chip(null, 'The phone’s')}</div>
      ${problem}
      <p class="fine" id="voice-used">${charsUsed().toLocaleString()} of ${FREE.toLocaleString()} free characters used this month, on this device. ${usedUp() ? 'That’s about all of them, so the phone’s voice is used until next month.' : 'Close to the end of them, the phone’s voice takes over, so it doesn’t cost anything.'}</p>
      <p class="fine">What’s read aloud is sent to Google. If it can’t be reached, the phone’s voice is used.</p>
      <button class="link-btn" id="voice-remove" @click=${() => this.removeKey()}>Remove the Google key</button>`;
  }
  private setup(problem: unknown) {
    return html`
      <p>Replies are read with the phone’s own voice. Google’s sound much more natural, and the first million characters a month (about 16 hours of talking) are free. They need a key of your own.</p>
      <ol class="steps">
        <li>Open <a href="https://console.cloud.google.com/apis/library/texttospeech.googleapis.com" target="_blank" rel="noopener">Cloud Text-to-Speech</a> in Google Cloud, sign in, and enable it. It asks for a project and a billing account.</li>
        <li>Under <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Credentials</a>, create an API key and copy it.</li>
        <li>In the key’s settings, limit it to ${keySite() ? html`this website, <b>${keySite()}</b>, and to ` : nothing}the Cloud Text-to-Speech API.${keySite() ? nothing : ' (Not to a website: this app isn’t one, so the key wouldn’t work here.)'}</li>
        <li>Paste it here.</li>
      </ol>
      <label class="field">
        <span class="field-label">Google API key</span>
        <input id="voice-key" type="password" autocomplete="off" spellcheck="false">
      </label>
      ${problem}
      <p class="fine">The key is stored only on this device (not in backups). What’s read aloud is sent to Google.</p>
      <button class="primary-btn" id="voice-save" ?disabled=${this.trying} @click=${() => this.saveKey()}>${this.trying ? 'Trying it…' : 'Save and try it'}</button>`;
  }
}
