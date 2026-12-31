import './styles.css';
// Lit first: it uses Math.random once as it loads, so loading it up front keeps the end-to-end
// tests' seeded picks the same whichever screens use it.
import 'lit';
import { store, loadState, save, flush, setSaveErrorHandler } from './store.js';
import { kvFallback } from './db.js';
import { dateStr } from './dates.js';
import { $, $$, ui, registerViews, registerPanel, render, goTo, toast, closeSheet } from './ui/shell.js';
import { renderToday } from './ui/today.js';
import { renderTunes } from './ui/tunes.js';
import { renderProgress } from './ui/progress.js';
import { renderSettings } from './ui/settings.js';
import { renderDiary } from './ui/diary.js';
import { cleanupMedia, savingMedia, recoverTakes } from './media.js';
import { addEntry } from './diary.js';
import { dataChanged } from './commands/index.js';
import { mountMetronomePill } from './ui/metronome.js';
import { mountTunerPill } from './ui/tuner.js';
import { openAssistant, closeBeside } from './ui/assistant.js';
import { rendered, changed } from './ui/wide.js';
import { mountExTimer } from './ui/extimer.js';
import { mountDronePill } from './ui/drone.js';
import { drone } from './drone.js';
import { exTimer } from './extimer.js';
import { settleLevels } from './practice.js';
import { heartbeat, HEARTBEAT_MS } from './practicetime.js';
import { metronome } from './metronome.js';
import { tuner } from './tuning.js';
import { maybeGreet } from './ui/greet.js';

// Come up without its styles (a home-screen app whose stylesheet didn't load, or not as itself —
// the page then looks like raw HTML): the app's files are fetched afresh, once. (Not your data, nor
// the instrument samples.)
// (Checked again once the page has loaded, so it doesn't act on a look taken too early.)
const styled = () => !!getComputedStyle(document.documentElement).getPropertyValue('--tabbar-h').trim();
if (!styled()) addEventListener('load', () => { if (!styled()) restyle(); }, { once: true });
async function restyle() {
  try {
    if (sessionStorage.getItem('woodshed-restyled')) return; // (once a session: no loop)
    sessionStorage.setItem('woodshed-restyled', '1');
  } catch { return; }
  try {
    for (const k of await caches.keys()) if (k.startsWith('woodshed-') && !k.startsWith('woodshed-samples')) await caches.delete(k);
  } catch { /* no caches */ }
  location.reload();
}

mountMetronomePill();
mountTunerPill();
registerViews({ today: renderToday, tunes: renderTunes, diary: renderDiary, progress: renderProgress, settings: renderSettings });
registerPanel({ rendered, changed });
// (The error's name is for working out what's wrong. Reloading gets a lost database back; the changes are
// in the copy kept beside it, see kvSet.)
setSaveErrorHandler((err) => {
  const name = (err as DOMException)?.name || 'unknown';
  console.error('Could not save', err);
  if (name === 'QuotaExceededError') return toast('Could not save — storage is full');
  const kept = kvFallback('state')?.savedAt === store.state.savedAt;
  toast(`Could not save (${name})`, kept ? { label: 'Reload', fn: () => location.reload() } : undefined);
});

// Ask the browser not to evict our data (matters most on iOS).
navigator.storage?.persist?.().catch(() => {});

$$('.tab[data-tab]').forEach((b) => (b.onclick = () => {
  if (ui.tab === b.dataset.tab) return window.scrollTo({ top: 0, behavior: 'smooth' });
  goTo(b.dataset.tab!); // (see index.html)
}));
$('#rail-ask').onclick = () => { if (store.state && !closeBeside()) openAssistant(); };
$('#talk').onclick = () => { if (store.state) openAssistant({ talk: true }); }; // (once the data's loaded)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ((e.target as Element).closest?.('#chat-dock')) closeBeside();
  else closeSheet();
});

document.addEventListener('visibilitychange', () => {
  if (!store.state) return; // still loading
  if (document.visibilityState === 'hidden') {
    heartbeat(); // the practice timer's end, in case the app doesn't come back
    flush();
  } else {
    // The timer stopped while away, or the app stayed open past the end of the practice day.
    if (heartbeat() === 'stopped' || store.state.plan?.date !== dateStr()) render();
    maybeGreet();
  }
});
// Shrinks the sticky header once the page is scrolled. Shrinking moves the page up, so it only
// grows back nearer the top (otherwise it could flicker between the two around one point).
window.addEventListener('scroll', () => {
  const y = window.scrollY;
  const on = document.body.classList.contains('scrolled');
  if (!on && y > 60) document.body.classList.add('scrolled');
  else if (on && y < 4) document.body.classList.remove('scrolled');
}, { passive: true });
window.addEventListener('pagehide', () => { if (store.state) heartbeat(); flush(); });
setInterval(() => {
  if (store.state && document.visibilityState === 'visible' && heartbeat() === 'stopped') render();
}, HEARTBEAT_MS);

loadState().then(
  () => {
    heartbeat(); // carries on a running timer, or stops it if the app was closed a while
    if (settleLevels()) save();
    render();
    mountExTimer();
    mountDronePill();
    maybeGreet();
    tellStarted();
    // A take cut off last time (the app closed while recording, or before it was kept): in a note.
    recoverTakes(addEntry).then((ids) => {
      if (ids.length) {
        dataChanged();
        save();
        render();
        toast(ids.length > 1 ? `${ids.length} recordings that were cut off are in your diary` : 'A recording that was cut off is in your diary');
      }
      cleanupMedia();
    });
  },
  (err) => {
    // Don't start over from the seed list: the saved data is probably still there.
    console.error('Could not load saved data', err);
    const newer = (err as Error)?.message === 'newer';
    $('#view').innerHTML = `
      <div class="load-error">
        <h2>Couldn’t open your practice data</h2>
        <p>${newer ? 'It was saved by a newer version of Woodshed than this one. It’s all still there: update the app, or close and reopen it.' : 'Your saved data couldn’t be read just now. It’s usually still there — try again.'}</p>
        <button class="primary-btn">Try again</button>
      </div>`;
    $('.load-error button').onclick = () => location.reload();
  },
);

// Updates: a home-screen app restored from memory keeps running the old version, so check for a
// new one whenever the app comes back, and when it's installed reload — straight away if nothing
// is going on (no sheet open, metronome, tuner and exercise timer off), otherwise offer it and do it the next time
// the app comes back.
let pendingReload = false;
const idle = () => !document.querySelector('#sheet-root.open, #chat-dock.open') && !metronome.state.running && !tuner.state.running && !drone.on && !exTimer.busy && !savingMedia();
// Whatever hasn't been written yet is saved first (a reload mid-save would lose it); if it
// can't be, no reload (it would lose what's only in memory).
const reload = () => flush().then((saved) => { if (saved) location.reload(); });
function updated() {
  if (idle()) return reload();
  pendingReload = true;
  toast('A new version of Woodshed is ready', { label: 'Reload', fn: reload });
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && pendingReload && idle()) reload();
});
// The iPhone app fetches new versions itself, and says when it has one (ios/Woodshed/WebViewController.swift).
addEventListener('woodshed-update', updated);
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; } // the first install: nothing to replace
    updated();
  });
}

// Tells the iPhone app that this version started: one that doesn't is given up for the last that did.
function tellStarted() {
  type Shell = { messageHandlers?: { woodshed?: { postMessage(message: string): void } } };
  (window as { webkit?: Shell }).webkit?.messageHandlers?.woodshed?.postMessage('started');
}
