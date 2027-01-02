import { test, expect } from './app.js';

// A “recording”: 40 bars of a second each, each a tone of its own (300 Hz, 320, 340…), so what's heard says
// which bar it is, whatever the speed.
const RATE = 16000, HZ = (bar) => 300 + bar * 20;
function recording(bars = 40) {
  const n = bars * RATE, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  let phase = 0;
  for (let i = 0; i < n; i++) { phase += (2 * Math.PI * HZ(Math.floor(i / RATE))) / RATE; wav.writeInt16LE(Math.round(Math.sin(phase) * 9000), 44 + i * 2); }
  return wav;
}

// Listens to what goes to the speakers: window.__bars(ms) is the bars heard over the next so many ms, in order
// (null for silence), a reading every 40 ms or so.
const listening = () => {
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !(this instanceof ScriptProcessorNode)) {
      const ctx = this.context;
      if (!ctx.__ear) {
        ctx.__ear = ctx.createScriptProcessor(2048, 1, 1);
        window.__heard ??= [];
        ctx.__ear.onaudioprocess = (e) => {
          if (ctx.dead) return window.__heard.push(null);
          const x = e.inputBuffer.getChannelData(0);
          let first = -1, last = -1, n = 0, loud = 0;
          for (let i = 1; i < x.length; i++) {
            loud = Math.max(loud, Math.abs(x[i]));
            if (x[i - 1] < 0 && x[i] >= 0) { const at = i - 1 + x[i - 1] / (x[i - 1] - x[i]); if (first < 0) first = at; else n++; last = at; }
          }
          window.__heard.push(loud < 0.02 || n < 3 ? null : ((n * ctx.sampleRate) / (last - first) - 300) / 20);
        };
        connect.call(ctx.__ear, ctx.destination);
      }
      connect.call(this, ctx.__ear);
    }
    return connect.call(this, to, ...rest);
  };
  window.__bars = async (ms) => { window.__heard = []; await new Promise((r) => setTimeout(r, ms)); return window.__heard.slice(); };
};
// Which bars were heard, for long enough to tell.
const barsIn = async (page, ms) => {
  const all = (await page.evaluate((n) => window.__bars(n), ms)).filter((x) => x != null && Math.abs(x - Math.round(x)) < 0.15).map(Math.round);
  return [...new Set(all)].filter((b) => all.filter((x) => x === b).length > 1).sort((a, b) => a - b);
};

const track = async (ui) => (await ui.saved()).state.tracks[0];
const place = (page) => page.locator('#s-place');

// A tune with the recording added and open.
async function open(page, ui) {
  await page.addInitScript(listening);
  await ui.start();
  await ui.details(page.locator('.card:not(.b-exercise)'));
  await page.setInputFiles('#track-file', { name: 'Blues take 2.wav', mimeType: 'audio/wav', buffer: recording() });
  await expect(page.locator('ws-slow #s-play')).toBeEnabled();
}
// With its first loop marked: 12 bars from bar 4 on.
async function marked(page, ui, more = '{}') {
  await open(page, ui);
  await ui.editSavedClosed(`(s) => { Object.assign(s.tracks[0], { grid: { chorus: 12, marks: [{ bar: 0, at: 4 }, { bar: 12, at: 16 }] }, loop: { from: 0, bars: 12 } }, ${more}); }`);
  await ui.tab('tunes');
  const id = (await track(ui)).itemId, tune = (await ui.saved()).state.items.find((t) => t.id === id).name;
  await page.fill('#q', tune);
  await page.locator('#tune-list .row', { hasText: tune }).first().click();
  await page.locator('.track-open').click();
  await expect(page.locator('ws-slow #s-play')).toBeEnabled();
}

test('a recording is added to a tune, and its first loop marked as it plays; the rest follow', async ({ page, ui }) => {
  await open(page, ui);
  await expect(page.locator('#s-name')).toHaveValue('Blues take 2');
  await page.click('#s-play');
  await expect.poll(async () => (await barsIn(page, 500)).length).toBeGreaterThan(0);
  await page.click('#s-by-loop');
  await page.click('#s-mark-start');
  await page.waitForTimeout(4200);
  await page.click('#s-mark-end');
  // How many bars it is can be put right, and the loops after it go by it.
  const bars = page.locator('#s-bars');
  await expect(bars).toBeVisible();
  while (Number(await bars.locator('output').textContent()) > 4) await bars.locator('[data-d="-1"]').click();
  while (Number(await bars.locator('output').textContent()) < 4) await bars.locator('[data-d="1"]').click();
  const before = await track(ui);
  await expect.poll(async () => (await track(ui)).loop).toEqual({ from: 0, bars: 4 });
  const [a, b] = (await track(ui)).grid.marks;
  expect(b.at - a.at).toBeGreaterThan(3.9); expect(b.at - a.at).toBeLessThan(5.5);
  expect(before.clip.size).toBeGreaterThan(0);
  await ui.expectNoSideScroll();
  await page.click('#s-next');
  await expect(place(page)).toContainText('bars 5–8');
  await expect.poll(async () => (await track(ui)).loop).toEqual({ from: 4, bars: 4 });
  // It's kept with the tune.
  await ui.backdrop();
  await expect(page.locator('.track-open')).toContainText('Blues take 2');
});

test('a loop goes round, slower at the same pitch; the next, and a part of it, come from it', async ({ page, ui }) => {
  await marked(page, ui);
  await expect(place(page)).toHaveText('Chorus 1');
  await page.click('[data-size="2"]');
  await expect(place(page)).toHaveText('Chorus 1 · bars 1–2');
  await page.click('#s-play');
  await page.waitForTimeout(300);
  expect(await barsIn(page, 4500)).toEqual([4, 5]);
  await page.click('#s-next');
  await expect(place(page)).toHaveText('Chorus 1 · bars 3–4');
  await page.waitForTimeout(300);
  expect(await barsIn(page, 2500)).toEqual([6, 7]);
  // Half speed: twice as long on each, and the same notes.
  await page.locator('#s-rate').fill('50');
  await expect(page.locator('#s-speed output')).toHaveText('50%');
  await page.click('[data-size="1"]');
  await page.waitForTimeout(300);
  expect(await barsIn(page, 2500)).toHaveLength(1);
  // The next chorus, which was never marked.
  await page.click('[data-size="12"]');
  await page.click('#s-next');
  await expect(place(page)).toHaveText('Chorus 2');
  await page.waitForTimeout(300);
  expect(await barsIn(page, 1200)).toEqual([16]);
  await expect.poll(async () => (await track(ui)).rate).toBe(0.5);
  // Closed, it's silent; opened again, it's as it was left, and plays.
  await ui.backdrop();
  expect(await barsIn(page, 500)).toEqual([]);
  await page.locator('.track-open').click();
  await expect(page.locator('#s-play')).toBeEnabled();
  await expect(place(page)).toHaveText('Chorus 2');
  await page.click('#s-play');
  await page.waitForTimeout(300);
  expect(await barsIn(page, 1200)).toEqual([16]);
});

test('back to the start of the loop: playing, it plays on from there; stopped, it waits there', async ({ page, ui }) => {
  await marked(page, ui, '{ loop: { from: 4, bars: 8 } }');
  const at = () => page.evaluate(() => document.querySelector('ws-slow').player.at);
  const top = page.locator('#s-top');
  await expect(top).toHaveAttribute('aria-label', 'Back to the start of the loop');
  await page.click('#s-play');
  await expect.poll(at).toBeGreaterThan(10.5); // (it's from 8 to 16)
  await top.click();
  expect(await at()).toBeLessThan(8.8);
  await page.waitForTimeout(200);
  expect((await barsIn(page, 700))[0]).toBe(8);
  await expect.poll(at).toBeGreaterThan(9.5);
  await page.click('#s-play'); // stopped
  await top.click();
  expect(await at()).toBe(8);
  await expect(page.locator('#s-play')).toHaveText('Play');
  // With a lead-in, that's where it starts; with no loop, the recording's own beginning.
  await page.click('#s-lead');
  await top.click();
  expect(await at()).toBe(7);
  await page.click('#s-whole');
  await expect(top).toHaveAttribute('aria-label', 'Back to the beginning');
  await top.click();
  expect(await at()).toBe(0);
  await ui.expectNoSideScroll();
});

test('after another app’s had the sound, it plays again', async ({ page, ui }) => {
  // (As on an iPhone: the old audio goes on as if it were playing, and nothing's heard.)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
    const Real = window.AudioContext;
    window.contexts = [];
    window.AudioContext = class extends Real { constructor(...a) { super(...a); window.contexts.push(this); } };
    window.away = (hidden) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); };
  });
  await marked(page, ui, '{ loop: { from: 4, bars: 2 } }');
  await page.click('#s-play');
  await page.waitForTimeout(300);
  expect(await barsIn(page, 2500)).toEqual([8, 9]);
  const n = await page.evaluate(() => { window.away(true); window.contexts.at(-1).suspend(); return window.contexts.length; });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.contexts.at(-1).state)).toBe('suspended'); // (not taken back)
  await page.evaluate(() => { window.away(false); for (const c of window.contexts) c.dead = true; });
  await expect(page.locator('#s-play')).toHaveText('Play');
  await page.click('#s-play');
  await expect(page.locator('#s-play')).toHaveText('Stop');
  expect(await page.evaluate(() => window.contexts.length)).toBe(n + 1);
  await page.waitForTimeout(300);
  expect(await barsIn(page, 2500)).toEqual([8, 9]);
  // And setting a bound.
  await page.click('#s-play');
  await page.evaluate(() => { window.away(true); window.away(false); for (const c of window.contexts) c.dead = true; });
  await page.click('#s-start');
  await page.waitForTimeout(1500);
  expect((await barsIn(page, 3000))[0]).toBe(8);
});

test('without the engine for it, it says so', async ({ page, ui, pageErrors }) => {
  pageErrors.allow(/./);
  await page.addInitScript(() => { AudioWorklet.prototype.addModule = async () => { throw new Error('no'); }; });
  await ui.start();
  await ui.details(page.locator('.card:not(.b-exercise)'));
  await page.setInputFiles('#track-file', { name: 'x.wav', mimeType: 'audio/wav', buffer: recording(4) });
  await expect(page.locator('#s-problem')).toContainText('Couldn’t open this recording');
  // And something that isn't sound is turned away.
  await ui.backdrop();
  await page.setInputFiles('#track-file', { name: 'x.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('no') });
  await expect(page.locator('#toast')).toContainText('Couldn’t read that file');
  expect((await ui.saved()).state.tracks).toHaveLength(1);
});

test('a bound is set by ear: just its moment, over and over, as it’s nudged', async ({ page, ui }) => {
  await marked(page, ui);
  await page.click('[data-size="4"]');
  // The end: the last moments of bar 4 of it (the recording's 7), and nothing after.
  await page.click('#s-end');
  await page.waitForTimeout(300);
  expect(await barsIn(page, 3600)).toEqual([6, 7]);
  await ui.expectNoSideScroll();
  // Later, a lot: it runs into the next bar, so that's heard.
  const later = page.locator('#s-nudge [data-by="0.05"]');
  for (let i = 0; i < 6; i++) await later.click();
  await page.waitForTimeout(300);
  expect(await barsIn(page, 3600)).toEqual([6, 7, 8]);
  // Inside a chorus that's been marked, only this one moves.
  await expect(page.locator('#s-rest [data-v="one"]')).toHaveClass(/on/);
  await expect.poll(async () => (await track(ui)).grid.marks.map((m) => [m.bar, +m.at.toFixed(2)])).toEqual([[0, 4], [4, 8.3], [8, 12], [12, 16]]);
  // With the ones after it, as far.
  await page.click('#s-rest [data-v="rest"]');
  await page.locator('#s-nudge [data-by="-0.05"]').click();
  await expect.poll(async () => (await track(ui)).grid.marks.map((m) => [m.bar, +m.at.toFixed(2)])).toEqual([[0, 4], [4, 8.25], [8, 11.95], [12, 15.95]]);
  // The start of the next one is that same bound.
  await page.click('#s-next');
  await page.click('#s-start');
  await expect(page.locator('#s-start')).toContainText('0:08.2');
  await page.waitForTimeout(300);
  expect(await barsIn(page, 3600)).toEqual([8, 9]);
  // Done: round the whole loop again.
  await page.click('#s-start');
  await expect(page.locator('#s-nudge')).toHaveCount(0);
  await expect(page.locator('#s-play')).toHaveText('Stop');
});

test('the last loop’s end pushes the ones after it; held, a nudge keeps going', async ({ page, ui }) => {
  await marked(page, ui);
  await page.click('#s-end');
  await expect(page.locator('#s-rest [data-v="rest"]')).toHaveClass(/on/);
  const b = await page.locator('#s-nudge [data-by="0.01"]').boundingBox();
  await page.mouse.move(b.x + 10, b.y + 10);
  await page.mouse.down();
  await page.waitForTimeout(1200);
  await page.mouse.up();
  const at = async () => (await track(ui)).grid.marks.at(-1).at;
  await expect.poll(at).toBeGreaterThan(16.05);
  await page.waitForTimeout(400);
  const end = await at();
  await page.waitForTimeout(400);
  expect(await at()).toBe(end); // (let go, it stays)
  await page.click('#s-next');
  await expect(page.locator('#s-end')).toContainText(`0:${Math.floor((end + end - 4) * 10) / 10}`);
});

test('a recording taken out comes back with Undo, its sound kept', async ({ page, ui }) => {
  await marked(page, ui);
  await page.click('#s-menu');
  await page.locator('.menu-pop button', { hasText: 'Remove this recording' }).click();
  await expect.poll(async () => (await ui.saved()).state.tracks.length).toBe(0);
  await page.locator('.toast button', { hasText: 'Undo' }).click();
  await expect.poll(async () => (await ui.saved()).state.tracks.length).toBe(1);
  expect((await ui.saved()).clipIds).toHaveLength(1);
});

test('the bars are tapped along to, and the loops and the lead-in go by them', async ({ page, ui }) => {
  await open(page, ui);
  const tap = page.locator('#s-tap');
  await expect(tap).toBeDisabled(); // (nothing to tap along to yet)
  await page.click('#s-play');
  // Tapped by where the recording is: on the 1 of its bars 2 to 6 (a second each).
  for (let bar = 2; bar <= 6; bar++) {
    await page.waitForFunction((t) => document.querySelector('ws-slow').player.at >= t, bar, { polling: 10 });
    await tap.dispatchEvent('pointerdown');
  }
  await expect(page.locator('#s-tempo')).toContainText(/A bar is (0\.9[5-9]|1\.0[0-5]) seconds/);
  await ui.expectNoSideScroll();
  await page.click('#s-tapped');
  await expect(place(page)).toHaveText('Chorus 1 · bars 1–4');
  await expect(page.locator('#s-chorus')).toBeVisible();
  await expect.poll(async () => (await track(ui)).loop).toEqual({ from: 0, bars: 4 });
  const { grid } = await track(ui);
  expect(Math.abs(grid.marks[0].at - 2)).toBeLessThan(0.15);
});

test('the bar before leads in to the loop, each time round', async ({ page, ui }) => {
  await marked(page, ui, '{ loop: { from: 4, bars: 1 } }');
  await page.click('#s-play');
  await page.waitForTimeout(300);
  expect(await barsIn(page, 2500)).toEqual([8]);
  await page.click('#s-lead');
  await page.waitForTimeout(1300);
  expect(await barsIn(page, 4500)).toEqual([7, 8]);
  await expect.poll(async () => (await track(ui)).lead).toBe(true);
  // Setting a bound is about the bound: no lead-in there.
  await page.click('#s-start');
  await page.waitForTimeout(300);
  expect(await barsIn(page, 2500)).toEqual([8]);
});

test('loops by hand, without bars: each on its own, and the next follows on', async ({ page, ui }) => {
  await open(page, ui);
  await page.click('#s-mode [data-v="hand"]');
  await page.click('#s-play');
  await page.waitForTimeout(1200);
  await page.click('#s-mark-start');
  await page.waitForTimeout(2200);
  await page.click('#s-mark-end');
  await expect(place(page)).toHaveText('Loop 1 of 1');
  await expect(page.locator('[data-size]')).toHaveCount(0);
  await page.click('#s-next');
  await expect(place(page)).toHaveText('Loop 2 of 2');
  const spots = async () => (await track(ui)).spots;
  await expect.poll(async () => (await spots()).length).toBe(2);
  const [one, two] = await spots();
  expect(two[0]).toBe(one[1]);
  expect(two[1] - two[0]).toBeCloseTo(one[1] - one[0], 5);
  // Moving one leaves the other alone.
  await page.click('#s-start');
  await expect(page.locator('#s-rest')).toHaveCount(0);
  await page.locator('#s-nudge [data-by="0.05"]').click();
  await expect.poll(async () => +((await spots())[1][0] - two[0]).toFixed(3)).toBe(0.05);
  expect((await spots())[0]).toEqual(one);
  // The bars are still there to set; and back to these.
  await page.click('#s-mode [data-v="bars"]');
  await expect(page.locator('#s-tap')).toBeVisible();
  await page.click('#s-mode [data-v="hand"]');
  await expect(place(page)).toHaveText('Loop 1 of 2');
  await page.click('#s-menu');
  await page.locator('.menu-pop button', { hasText: 'Take out this loop' }).click();
  await expect(place(page)).toHaveText('Loop 1 of 1');
});

test('a take is slowed down from its note, and the way back is the note', async ({ page, ui }) => {
  await ui.start();
  await page.click('#today-rec');
  await expect(page.locator('#rec-go')).toBeEnabled();
  await page.click('#rec-go');
  await page.waitForTimeout(1500);
  await page.click('#rec-go');
  await page.fill('#rec-text', 'Bridge of Solar');
  await page.fill('#rec-tune', 'Solar');
  await page.click('#rec-keep');
  await ui.tab('diary');
  await page.locator('.note', { hasText: 'Bridge of Solar' }).click();
  await page.click('[data-clip-slow]');
  await expect(page.locator('#s-play')).toBeEnabled();
  await expect(page.locator('#s-name')).toHaveValue(/^Solar, /);
  await ui.backdrop();
  await expect(page.locator('#n-text')).toHaveValue('Bridge of Solar');
  // The same one the next time, and its sound is the take's own.
  await page.click('[data-clip-slow]');
  await expect(page.locator('#s-play')).toBeEnabled();
  const { state, clipIds } = await ui.saved();
  expect(state.tracks).toHaveLength(1);
  expect(clipIds).toEqual([state.tracks[0].clip.id]);
});

test('tunes to transcribe: a switch on each, and a filter in the library', async ({ page, ui }) => {
  await ui.start();
  await ui.tab('tunes');
  const names = page.locator('#tune-list .row b');
  await page.click('[data-f="transcribe"]');
  await expect(page.locator('#tune-list .empty')).toBeVisible();
  await page.click('[data-f="all"]');
  await page.fill('#q', 'Solar');
  await page.locator('#tune-list .row', { hasText: 'Solar' }).first().click();
  const wanted = page.locator('#f-transcribe');
  await expect(wanted).not.toBeChecked();
  await wanted.check();
  await ui.expectNoSideScroll();
  await ui.backdrop();
  await page.fill('#q', '');
  await page.click('[data-f="transcribe"]');
  await expect(names).toHaveText(['Solar']);
  // Kept, and off again takes it out of the list.
  await page.waitForTimeout(400);
  await page.reload();
  await ui.tab('tunes');
  await expect(names).toHaveText(['Solar']);
  await page.locator('#tune-list .row').click();
  await expect(wanted).toBeChecked();
  await wanted.uncheck();
  await ui.backdrop();
  await expect(page.locator('#tune-list .empty')).toBeVisible();
});
