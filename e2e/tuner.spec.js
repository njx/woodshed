import { test, expect } from './app.js';

// The fake microphone plays concert B♭3 8 cents sharp, then a D4 sagging from in tune to 25 cents
// flat (see tone.js).
test('the tuner names notes as written for the instrument, octave and all, and follows the pitch', async ({ page, ui }) => {
  await ui.start({ instruments: ['tenor'] });
  await page.click('#today-tuner');
  await expect(page.locator('.sheet .eyebrow')).toContainText('Tenor sax');

  const seen = new Set();
  for (let i = 0; i < 45; i++) {
    seen.add(`${await page.locator('#t-note .t-name').textContent()} ${await page.locator('#t-note small').textContent()} | ${await page.locator('#t-cents').textContent()}`.replace(/\s+/g, ' '));
    await page.waitForTimeout(150);
  }
  const readings = [...seen];
  // B♭3 concert is a written C5 on a tenor sax (a 9th above); 8 cents sharp (±2).
  expect(readings.some((r) => /^C5 concert B♭3 \| \+([6-9]|10) cents sharp$/.test(r))).toBe(true);
  // D4 concert is a written E5; it starts in tune and goes flat.
  expect(readings.some((r) => /^E5 concert D4 \| In tune$/.test(r))).toBe(true);
  expect(readings.some((r) => /^E5 concert D4 \| −(1[5-9]|2\d) cents flat$/.test(r))).toBe(true);
  await ui.expectNoSideScroll();

  // Reference pitch is adjustable and remembered.
  await page.click('[data-a4="1"]');
  await expect(page.locator('#t-a4')).toHaveText('441');
  await ui.backdrop();
  await expect.poll(async () => (await ui.saved()).state.settings.a4).toBe(441);
});

test('the tuner times each note: running while it sounds, then the last note’s length, until the next', async ({ page, ui }) => {
  await ui.start({ instruments: ['tenor'] });
  // Everything the length line shows.
  await page.evaluate(() => {
    window.lens = [];
    new MutationObserver(() => {
      const t = document.getElementById('t-len')?.textContent.replace(/\s+/g, ' ').trim();
      if (t && t !== window.lens.at(-1)) window.lens.push(t);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.click('#today-tuner');
  // The fake mic: B♭3 (a written C5) for 2.5 s, half a second’s rest, D4 (E5) for 3 s, a rest.
  const lastOf = (note) => page.evaluate((note) => window.lens.filter((t) => t.startsWith(`Last note, ${note} `)).map((t) => parseFloat(t.split(' ').at(-2))), note);
  await expect.poll(() => lastOf('C5'), { timeout: 15_000 }).not.toEqual([]);
  await expect.poll(() => lastOf('E5'), { timeout: 15_000 }).not.toEqual([]);
  const lens = await page.evaluate(() => window.lens);
  // Whole notes (a reading that began mid-note would be shorter), without the rest after.
  expect(Math.max(...await lastOf('C5'))).toBeGreaterThanOrEqual(2.3);
  expect(Math.max(...await lastOf('C5'))).toBeLessThanOrEqual(2.6);
  expect(Math.max(...await lastOf('E5'))).toBeGreaterThanOrEqual(2.8);
  expect(Math.max(...await lastOf('E5'))).toBeLessThanOrEqual(3.1);
  // While a note sounds, its length counts up in tenths, and starts again for the next one.
  const running = lens.filter((t) => t.startsWith('This note ')).map((t) => parseFloat(t.split(' ').at(-2)));
  expect(running.length).toBeGreaterThan(20);
  expect(lens.every((t) => /^(This note|Last note, [A-G][♭♯]?\d) \d+\.\d s$/.test(t))).toBe(true);
  const restarts = running.filter((v, i) => i && v < running[i - 1]);
  expect(restarts.length).toBeGreaterThanOrEqual(1);
  expect(Math.min(...restarts)).toBeLessThan(0.5);
  // The last note stays until the next one starts (not cleared by the rest).
  await expect(page.locator('#t-len')).not.toBeEmpty();
});

test('long tones: with tracking on, each held note is saved, and its chart shows the longest each day', async ({ page, ui }) => {
  await ui.start({ instruments: ['tenor'] });
  // Long tones on concert B♭3 (a written C5) three days ago and yesterday.
  await ui.editSavedClosed((s) => {
    const day = (n) => { const d = new Date(Date.now() - 4 * 3600000 - n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    s.longTones = [{ id: 'lt1', date: day(3), at: 1, midi: 58, ms: 1900 }, { id: 'lt2', date: day(1), at: 2, midi: 58, ms: 2100 }];
  });
  const tones = async () => (await ui.saved()).state.longTones;
  await page.click('#today-tuner');
  const track = page.locator('#t-track');
  await expect(track).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#t-hist')).toHaveCount(0);
  await track.click();
  await expect(track).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#t-hist')).toBeVisible();
  // The fake mic: B♭3 for 2.5 s, a rest, D4 (E5) for 3 s: each is saved as it ends.
  // (The first can be cut short: the tuner may start partway through a note. And a note measures a
  // little short, more so on a slow machine: it's from one look at the sound to another. The timing
  // itself is tested in test/pitch.test.js.)
  const longest = async (midi) => Math.max(0, ...(await tones()).filter((t) => t.midi === midi && !t.id.startsWith('lt')).map((t) => t.ms));
  await expect.poll(() => longest(58), { timeout: 15_000 }).toBeGreaterThanOrEqual(2150);
  await expect.poll(() => longest(62), { timeout: 15_000 }).toBeGreaterThanOrEqual(2650);
  expect(await longest(58)).toBeLessThanOrEqual(2600); // (not counting the rest after it)
  expect(await longest(62)).toBeLessThanOrEqual(3100);
  // How steady each was: B♭ 8 cents sharp throughout; D sagging 25 cents over its 3 seconds.
  const whole = async (midi, min) => (await tones()).find((t) => t.midi === midi && t.ms >= min && !t.id.startsWith('lt')).steady;
  const bb = await whole(58, 2150), d = await whole(62, 2650);
  expect(bb.avg).toBeGreaterThan(5); expect(bb.avg).toBeLessThan(11);
  expect(Math.abs(bb.drift)).toBeLessThan(4);
  expect(bb.wobble).toBeLessThan(4);
  expect(bb.score).toBeGreaterThanOrEqual(78); expect(bb.score).toBeLessThanOrEqual(88);
  expect(d.drift).toBeLessThan(-18); expect(d.drift).toBeGreaterThan(-32);
  expect(d.score).toBeGreaterThanOrEqual(62); expect(d.score).toBeLessThanOrEqual(78);
  // Shown as it sounds, too.
  await expect(page.locator('#t-steady')).toHaveText(/^Steadiness \d+ · [+−]?\d+¢ avg · drift [+−]?\d+¢ · wobble ±\d+¢$/, { timeout: 10_000 });
  // The chart for C5 (as its note comes round): three days, today’s highlighted, against the best before.
  const chart = () => page.evaluate(() => {
    const text = (sel) => document.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim();
    const head = text('#t-hist .t-hist-head');
    if (!head?.startsWith('C5')) return null;
    return {
      head, vs: text('#t-hist .t-hist-vs'),
      bars: [...document.querySelectorAll('#t-hist .t-bar')].map((b) => `${b.querySelector('.t-bar-v').textContent}${b.classList.contains('today') ? '*' : ''}`),
      tries: [...document.querySelectorAll('#t-tries .t-try')].map((li) => li.querySelector('b').textContent),
    };
  });
  await expect.poll(chart, { timeout: 15_000 }).toMatchObject({ head: 'C5 · longest each day', bars: ['1.9', '2.1', expect.stringMatching(/^2\.[1-6]\*$/)] });
  expect((await chart()).vs).toMatch(/^Today 2\.[1-6] s · before 2\.1 s$/);
  // Today’s tries at C5, each with its steadiness.
  expect((await chart()).tries).toContain((await longest(58) / 1000).toFixed(1) + ' s');
  await expect(page.locator('#t-tries .t-try small').first()).toHaveText(/^[+−]?\d+¢ avg · drift [+−]?\d+¢ · wobble ±\d+¢$/);
  // Steadiness each day instead: only today’s has it (the earlier ones were saved before it was measured).
  await page.click('#t-hist [data-by="steady"]');
  await expect.poll(chart, { timeout: 15_000 }).toMatchObject({ head: 'C5 · average steadiness each day', bars: [expect.stringMatching(/^(7[89]|8[0-8])\*$/)] });
  await page.screenshot({ path: test.info().outputPath('long-tones-steadiness.png') });
  await ui.onSmallPhone(async () => expect(await page.locator('.t-hist-top .chips').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)); // (all four fit)
  await page.click('#t-hist [data-by="wobble"]');
  await expect.poll(chart, { timeout: 15_000 }).toMatchObject({ head: 'C5 · average wobble each day', bars: [expect.stringMatching(/^[0-4]\*$/)] });
  await page.click('#t-hist [data-by="volume"]');
  await expect.poll(chart, { timeout: 15_000 }).toMatchObject({ head: 'C5 · how uneven the volume was, each day', bars: [expect.stringMatching(/^[01]\.\d\*$/)] });
  await expect(page.locator('#t-tries .t-try-loud').first()).toHaveText(/^Volume −\d+(\.\d)? dB ±\d\.\d · even$/);
  await page.click('#t-hist [data-by="drift"]');
  await expect.poll(chart, { timeout: 15_000 }).toMatchObject({ head: 'C5 · average drift each day', bars: [expect.stringMatching(/^[+−]?[0-9]\*$/)] });
  await page.click('#t-hist [data-by="length"]');
  await ui.expectNoSideScroll();
  await page.screenshot({ path: test.info().outputPath('long-tones.png') });
  // Undo takes back the one just saved (a note that wasn’t a long tone); with tracking off, none are saved.
  await expect(page.locator('#toast')).toContainText(/Long tone: (C5|E5), \d\.\d s/, { timeout: 10_000 });
  await track.click();
  await page.waitForTimeout(500); // (saved: a quarter second after a change)
  const n = (await tones()).length;
  await page.click('#toast button'); // Undo
  await expect.poll(async () => (await tones()).length).toBe(n - 1);
  await page.waitForTimeout(4000); // (a note ends in any 3.5 s)
  expect((await tones()).length).toBe(n - 1);
  // It’s off again each time the tuner opens.
  await track.click();
  await ui.backdrop();
  await page.click('#today-tuner');
  await expect(page.locator('#t-track')).toHaveAttribute('aria-pressed', 'false');
});

test('Long tones is built in: its name stays, it can’t be deleted, and each long tone saved counts as playing it', async ({ page, ui }) => {
  await ui.start({ instruments: ['tenor'] });
  await ui.tab('tunes');
  await page.click('[data-lib="exercises"]');
  await page.fill('#q', 'Long tones');
  await page.locator('.row', { hasText: 'Long tones' }).first().click();
  await expect(page.locator('#x-name')).toHaveValue('Long tones');
  await expect(page.locator('#x-name')).toHaveAttribute('readonly', '');
  await page.click('#item-menu');
  await expect(page.locator('.menu-pop')).toBeVisible();
  await expect(page.locator('.menu-pop button', { hasText: 'Delete' })).toHaveCount(0);
  await page.click('#item-menu');
  // Into today’s set, then from its card: the tuner, tracking long tones.
  if (await page.locator('#add-today').count()) await page.click('#add-today');
  await ui.backdrop();
  await ui.tab('today');
  const card = page.locator('.card[data-item-id="long-tones"]');
  await expect(card).not.toHaveClass(/\bdone\b/);
  await ui.begin(card);
  await page.click('#today-tuner');
  await expect(page.locator('#t-track')).toHaveAttribute('aria-pressed', 'true');
  // A note held long enough is saved, and Long tones is played (once).
  await expect.poll(async () => (await ui.saved()).state.log.filter((e) => e.itemId === 'long-tones').length, { timeout: 15_000 }).toBe(1);
  await expect.poll(async () => (await ui.saved()).state.longTones.length, { timeout: 15_000 }).toBeGreaterThan(1);
  expect((await ui.saved()).state.log.filter((e) => e.itemId === 'long-tones')).toHaveLength(1);
  await ui.backdrop();
  await expect(card).toHaveClass(/\bdone\b/);
  await expect(card).toHaveClass(/\bactive\b/); // (still at it)
  // From its details, too.
  await ui.details(card);
  await page.click('#x-long-tones');
  await expect(page.locator('#t-track')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('from-sheet.png') });
});

test('concert view shows octaves', async ({ page, ui }) => {
  await ui.start();
  await page.click('#today-tuner');
  await expect(page.locator('#t-note')).toHaveText(/^(B♭3|D4)$/, { timeout: 10_000 });
});

test('the mini tuner: its circle on Today shows the note; a pill elsewhere; × stops it', async ({ page, ui }) => {
  await ui.start({ instruments: ['tenor'] });
  await page.click('#today-tuner');
  await page.click('#t-mini');
  await expect(page.locator('.sheet')).toHaveCount(0);
  // On Today, the tuner's circle keeps listening: a written C (concert B♭) or E (concert D).
  const circle = page.locator('#today-tuner');
  await expect(circle).toHaveClass(/\blive\b/);
  await expect(circle.locator('.hd-live')).toHaveText(/^[CE]$/, { timeout: 10000 });
  await expect(page.locator('.tuner-pill')).toBeHidden();
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(300);
  await expect(circle).toBeInViewport(); // the header stays
  await page.screenshot({ path: test.info().outputPath('mini.png') });
  // Elsewhere, a pill.
  await ui.tab('progress');
  const pill = page.locator('.tuner-pill');
  await expect(pill.locator('.tp-note')).toHaveText(/^[CE]$/, { timeout: 10000 });
  // Tap for the full tuner (still listening); Mini again, then × stops it.
  await pill.locator('.tp-open').click();
  await expect(page.locator('#t-dial')).toBeVisible();
  await expect(pill).toBeHidden();
  await page.click('#t-mini');
  await pill.locator('.tp-stop').click();
  await expect(pill).toBeHidden();
  await ui.tab('today');
  await expect(circle).not.toHaveClass(/\blive\b/);
  await ui.expectNoSideScroll();
});

test('the metronome’s circle shows the tempo while it runs', async ({ page, ui }) => {
  await ui.start();
  await page.click('#today-metro');
  await page.click('#m-go');
  await ui.backdrop();
  await expect(page.locator('#today-metro .hd-live')).toHaveText(/^\d+$/);
  await expect(page.locator('.metro-pill')).toBeHidden();
  // It flashes on the beat (briefly: watch it for a couple of seconds).
  const flashed = await page.evaluate(() => new Promise((resolve) => {
    const end = performance.now() + 2500;
    const look = () => {
      if (document.getElementById('today-metro')?.classList.contains('beat')) return resolve(true);
      if (performance.now() > end) return resolve(false);
      requestAnimationFrame(look);
    };
    look();
  }));
  expect(flashed).toBe(true);
});

test('the tuner circle shows sharp (an arc on top) and flat (underneath)', async ({ page, ui }) => {
  await ui.start({ instruments: ['tenor'] });
  await page.click('#today-tuner');
  await page.click('#t-mini');
  const circle = page.locator('#today-tuner');
  // The fake mic: B♭ 8 cents sharp, then a D sagging to 25 cents flat.
  const shot = async (cls, name) => {
    await expect(circle).toHaveClass(new RegExp(`\\b${cls}\\b`), { timeout: 10000 });
    const b = await circle.boundingBox();
    await page.screenshot({ path: test.info().outputPath(`${name}.png`), clip: { x: b.x - 14, y: b.y - 14, width: b.width + 28, height: b.height + 28 } });
    return circle.getAttribute('aria-label');
  };
  expect(await shot('sharp', 'sharp')).toMatch(/cents sharp$/);
  expect(await shot('flat', 'flat')).toMatch(/cents flat$/);
  await page.click('#today-tuner'); // the full tuner; closing it stops listening
  await ui.backdrop();
});

test('a drone: in the tuner, over other screens, and long tones aren’t saved while the mic can hear it', async ({ page, ui }) => {
  await page.addInitScript(() => {
    window.tones = []; // (the notes sounding)
    const make = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () { const o = make.call(this); window.tones.push(o); return o; };
  });
  const hz = (n) => page.evaluate((x) => window.tones.slice(-x).map((o) => Math.round(o.frequency.value * 10) / 10), n);
  await ui.start({ instruments: ['tenor'] });
  const saved = async () => (await ui.saved()).state.longTones.length;
  await page.click('#today-tuner');
  await page.click('#t-track');
  await page.click('#t-drone');
  await expect(page.locator('#d-note')).toHaveText('C5'); // (concert B♭3, as written for tenor)
  await page.click('#d-go');
  expect(await hz(2)).toEqual([233.1, 349.6]); // its fifth, pure
  await ui.expectNoSideScroll();
  // A whole round of the fake mic's notes: none saved.
  await page.waitForTimeout(7500);
  expect(await saved()).toBe(0);
  await page.check('#d-phones');
  await expect.poll(saved, { timeout: 12_000 }).toBeGreaterThan(0);
  await page.locator('#d-roots .chip', { hasText: /^D$/ }).click();
  await page.uncheck('#d-fifth');
  await page.click('#d-octave [data-v="2"]');
  expect(await hz(1)).toEqual([65.4]); // written D, concert C, low
  // Closed, it goes on, with a pill to open or stop it; and it's remembered.
  await ui.backdrop();
  const pill = page.locator('.drone-pill');
  await expect(pill).toContainText('D3');
  await ui.tab('diary');
  await pill.locator('.mp-open').click();
  await expect(page.locator('#d-go')).toHaveText('Stop');
  await ui.backdrop();
  await pill.locator('.mp-stop').click();
  await expect(pill).toBeHidden();
  await page.reload();
  await ui.tab('today');
  await page.click('#today-tuner');
  await page.click('#t-drone');
  await expect(page.locator('#d-note')).toHaveText('D3');
});
