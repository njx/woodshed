import { drone, midiOf, OCTAVES } from '../drone.js';
import { store } from '../store.js';
import { TRANSPOSITIONS } from '../constants.js';
import { concertName, writtenName, writtenNote } from '../pitch.js';
import { ICON, render } from './shell.js';
import { customElement, property } from 'lit/decorators.js';
import { View, html, nothing, raw, segButtons, openSheetView } from './lit.js';

// The drone (see drone.ts): its controls, in a sheet of their own or in the tuner; a row for it in an
// exercise's details; and a small pill on every screen while it plays.

const view = () => store.state.settings.view;
const name = () => writtenNote(midiOf(drone.set), view());

class DroneView extends View {
  private unsubscribe: (() => void) | null = null;
  connectedCallback() {
    super.connectedCallback();
    this.unsubscribe = drone.subscribe(() => this.requestUpdate());
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    this.unsubscribe?.();
  }
}

/** root: the note to have it on (concert, 0–11), if it isn't playing already. */
export function openDrone({ root, back }: { root?: number | null; back?: () => void } = {}): void {
  if (root != null && !drone.on) drone.change({ root });
  const el = document.createElement('ws-drone') as DronePanel;
  el.sheet = true;
  openSheetView(el, () => { render(); back?.(); });
}

@customElement('ws-drone')
export class DronePanel extends DroneView {
  @property({ attribute: false }) sheet = false;
  render() {
    const s = drone.set, v = view(), on = drone.on;
    return html`
      ${this.sheet ? html`<p class="eyebrow">Drone</p>` : nothing}
      <div class="drone-top">
        <p class="drone-note"><b id="d-note">${name()}</b>${v === 'c' ? nothing : html`<small>concert ${concertName(midiOf(s))}</small>`}</p>
        <button class="${on ? 'ghost-btn' : 'primary-btn'}" id="d-go" @click=${() => (on ? drone.stop() : drone.start())}>${raw(on ? ICON.stop : ICON.play)}<span>${on ? 'Stop' : 'Start'}</span></button>
      </div>
      <div class="chips wrap" id="d-roots">${Array.from({ length: 12 }, (_, i) => {
        const root = (i - TRANSPOSITIONS[v].offset + 12) % 12; // (from C, as written)
        return html`<button class="chip ${s.root === root ? 'on' : ''}" data-root=${root} aria-pressed=${String(s.root === root)} @click=${() => drone.change({ root })}>${writtenName(root, v)}</button>`;
      })}</div>
      <div class="setting"><div><b>Octave</b></div><div class="seg" id="d-octave">${segButtons([[OCTAVES[0], 'Low'], [OCTAVES[1], 'Middle'], [OCTAVES[2], 'High']] as const, s.octave, (octave) => drone.change({ octave }))}</div></div>
      <label class="setting"><div><b>With its fifth</b></div><input type="checkbox" id="d-fifth" .checked=${s.fifth} @change=${(e: Event) => drone.change({ fifth: (e.target as HTMLInputElement).checked })}></label>
      <label class="setting"><div><b>I’m on headphones</b><span>Out loud, the tuner hears the drone too, so long tones aren’t saved while it plays</span></div><input type="checkbox" id="d-phones" .checked=${s.headphones} @change=${(e: Event) => drone.change({ headphones: (e.target as HTMLInputElement).checked })}></label>`;
  }
}

// In an exercise's details, under its timer.
@customElement('ws-drone-row')
export class DroneRow extends DroneView {
  @property({ attribute: false }) root: number | null = null;
  @property({ attribute: false }) open!: () => void;
  render() {
    const what = drone.on ? html`<b>${name()}</b> playing` : this.root != null ? html`On <b>${writtenName(this.root, view())}</b>` : 'A held note to play against';
    return html`<div class="field-label row-label"><span>Drone</span></div>
      <button class="timer-row" id="x-drone" @click=${() => this.open()}><span class="tr-main">${what}</span><span class="tr-open">${raw(ICON.play)}Drone</span></button>`;
  }
}

export function mountDronePill(): void {
  document.body.appendChild(document.createElement('ws-drone-pill'));
}
@customElement('ws-drone-pill')
export class DronePill extends DroneView {
  render() {
    return html`<div class="drone-pill" ?hidden=${!drone.on}>${drone.on ? html`
      <button class="mp-open" aria-label="Open the drone" @click=${() => openDrone()}><b>${name()}</b><span>Drone</span></button>
      <button class="mp-stop" aria-label="Stop the drone" @click=${() => drone.stop()}>${raw(ICON.skip)}</button>` : nothing}</div>`;
  }
}
