import { test, expect } from './app.js';
import { message, connect } from './claude.js';

// Talking to the assistant: a tap listens, the next sends, and the reply is read aloud.
// Stand-ins for the phone's speech recognition (window.hear says something to it; `stuck` never
// starts) and its voice (window.spoken: what it read; speaking lasts until window.finishSpeaking,
// and a `silent` one never starts).
async function fakeVoice(page, opts = {}) {
  await page.addInitScript(({ stuck, silent }) => {
    window.listeners = 0;
    window.SpeechRecognition = class {
      start() {
        window.listeners++;
        this.live = true;
        this.results = [];
        if (stuck) return;
        setTimeout(() => this.onstart?.(), 20);
        window.hear = (transcript, isFinal = true) => {
          const at = this.results.findIndex((r) => !r.isFinal);
          this.results.splice(at < 0 ? this.results.length : at, 1, Object.assign([{ transcript }], { isFinal }));
          this.onresult?.({ resultIndex: 0, results: this.results });
        };
      }
      end() { if (this.live) { this.live = false; window.listeners--; this.onend?.(); } }
      stop() { if (!stuck) setTimeout(() => { window.lastWords?.(); this.end(); }, 30); }
      abort() { this.end(); }
    };
    window.spoken = [];
    let queue = [];
    window.finishSpeaking = () => { const q = queue; queue = []; q.forEach((u) => u.onend?.()); };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(window, 'speechSynthesis', { value: {
      speak(u) {
        if (!u.text.trim()) return; // (the silent one that lets it speak later)
        window.spoken.push(u.text);
        queue.push(u);
        if (!silent) setTimeout(() => u.onstart?.(), 0);
      },
      cancel() { const q = queue; queue = []; q.forEach((u) => u.onerror?.({ error: 'canceled' })); },
    } });
  }, opts);
}

async function mockReply(page, text) {
  const asked = [];
  await page.route('https://api.anthropic.com/**', (route) => {
    asked.push(JSON.parse(route.request().postData()).messages.at(-1).content.map((c) => c.text));
    return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: message([{ type: 'text', text }], 'end_turn') });
  });
  return asked;
}

// With a key set, so Talk goes straight to listening.
async function start(page, ui) {
  await ui.start();
  await connect(page);
  await ui.backdrop();
}
const spoken = (page) => page.evaluate(() => window.spoken);
const mic = (page) => page.locator('#chat-mic');

test('Talk listens straight away, the next tap sends, and the reply is read aloud', async ({ page, ui }) => {
  await fakeVoice(page);
  const asked = await mockReply(page, 'Play **Solar** next. It’s in C minor, so it sits well after B♭ blues.');
  await start(page, ui);
  await page.click('#talk');
  await expect(mic(page)).toHaveClass(/\bon\b/);
  await expect(page.locator('#chat-status')).toContainText('Listening');
  await page.waitForTimeout(50);
  // Shown as it's heard, and the last words, which come in after the tap, are sent too.
  await page.evaluate(() => window.hear('what should', false));
  await expect(page.locator('#chat-text')).toHaveValue('what should');
  await page.evaluate(() => { window.lastWords = () => window.hear('what should I play next'); });
  await mic(page).click();
  await expect(page.locator('.msg.user')).toHaveText('what should I play next');
  await expect(page.locator('.bot-text')).toContainText('Play Solar next.');
  expect(asked[0].at(-1)).toBe('what should I play next');
  expect(asked[0].join('\n')).toContain('read aloud');
  await expect.poll(async () => (await spoken(page)).join(' ')).toBe('Play Solar next. It’s in C minor, so it sits well after B flat blues.');
  expect(await page.evaluate(() => window.listeners)).toBe(0); // not listening while it speaks, nor after
  await expect(page.locator('#chat-status')).toContainText('Speaking');
  await page.evaluate(() => window.finishSpeaking());
  await expect(page.locator('#chat-status')).toHaveCount(0);
  await expect(page.locator('#chat-text')).toHaveValue('');
  expect(await page.evaluate(() => window.listeners)).toBe(0);
});

test('a typed question is answered quietly; Listen reads it; the speaker button turns reading off', async ({ page, ui }) => {
  await fakeVoice(page);
  const asked = await mockReply(page, 'Try Solar.');
  await start(page, ui);
  await page.click('#talk');
  await page.fill('#chat-text', 'what next');
  await page.click('#chat-send');
  await expect(page.locator('.bot-text')).toHaveText('Try Solar.');
  await page.click('[data-listen]');
  expect(await spoken(page)).toEqual(['Try Solar.']); // (once: not when it arrived)
  expect(asked[0].join('\n')).not.toContain('<voice>');
  await page.click('#chat-hush');
  await expect(page.locator('#chat-status')).toHaveCount(0);

  await page.click('#chat-aloud');
  await expect(page.locator('#chat-aloud')).toHaveAttribute('aria-pressed', 'false');
  await mic(page).click();
  await page.waitForTimeout(50);
  await page.evaluate(() => window.hear('and then'));
  await mic(page).click();
  await expect(page.locator('.bot-text')).toHaveCount(2);
  await expect(mic(page)).toBeEnabled();
  expect(await spoken(page)).toHaveLength(1);
  expect(asked[1].join('\n')).toContain('misheard');
  expect(asked[1].join('\n')).not.toContain('read aloud');
  await page.reload(); // remembered
  await expect(page.locator('.card').first()).toBeVisible();
  await page.click('#talk');
  await expect(page.locator('#chat-aloud')).toHaveAttribute('aria-pressed', 'false');
});

test('talking stops the metronome and the voice; closing the chat stops listening', async ({ page, ui }) => {
  await fakeVoice(page);
  await mockReply(page, 'Try Solar.');
  await start(page, ui);
  await page.click('#today-metro');
  await page.click('#m-go');
  await ui.backdrop();
  await expect(page.locator('#today-metro')).toHaveClass(/\blive\b/);
  await page.click('#talk');
  await page.waitForTimeout(50);
  await expect(page.locator('#today-metro')).not.toHaveClass(/\blive\b/);
  await page.evaluate(() => window.hear('what next'));
  await mic(page).click();
  await expect(page.locator('#chat-status')).toContainText('Speaking');
  await mic(page).click(); // talk over it
  await expect(page.locator('#chat-status')).toContainText('Listening');
  await ui.backdrop();
  expect(await page.evaluate(() => window.listeners)).toBe(0);
});

test('a mic that never starts gives up, and a tap stops it at once', async ({ page, ui }) => {
  await fakeVoice(page, { stuck: true });
  await start(page, ui);
  await page.click('#talk');
  await expect(mic(page)).toHaveClass(/\bon\b/);
  await expect(page.locator('#toast')).toContainText('Dictation didn’t start', { timeout: 9000 });
  await expect(mic(page)).not.toHaveClass(/\bon\b/);
  await mic(page).click();
  await expect(mic(page)).toHaveClass(/\bon\b/);
  await mic(page).click();
  await expect(mic(page)).not.toHaveClass(/\bon\b/);
  await expect(page.locator('.msg')).toHaveCount(0);
});

test('nothing heard sends nothing; a phone that won’t speak says so', async ({ page, ui }) => {
  await fakeVoice(page, { silent: true });
  await mockReply(page, 'Try Solar.');
  await start(page, ui);
  await page.click('#talk');
  await page.waitForTimeout(50);
  await mic(page).click();
  await expect(page.locator('#toast')).toContainText('Didn’t catch that');
  await expect(page.locator('.msg')).toHaveCount(0);
  await mic(page).click();
  await page.waitForTimeout(50);
  await page.evaluate(() => window.hear('what next'));
  await mic(page).click();
  await expect(page.locator('#toast')).toContainText('Couldn’t read that aloud', { timeout: 7000 });
  await expect(page.locator('#chat-status')).toHaveCount(0);
});

test('the mic is on every screen and over a tune’s details; the assistant hears what was open, and it’s there again after @narrow', async ({ page, ui }) => {
  await fakeVoice(page);
  const asked = await mockReply(page, 'Done.');
  await start(page, ui);
  const talk = page.locator('#talk');
  const ask = async (n) => {
    await talk.click();
    await page.waitForTimeout(50);
    await page.evaluate(() => window.hear('change this'));
    await mic(page).click();
    await expect.poll(() => asked.length).toBe(n);
    await expect(mic(page)).toBeEnabled();
  };
  for (const t of ['tunes', 'diary', 'progress', 'settings']) { await ui.tab(t); await talk.click({ trial: true }); }
  await ui.tab('tunes');
  await page.locator('#tune-list .row').first().click();
  const name = await page.locator('#f-name').inputValue();
  await ask(1);
  expect(asked[0].join('\n')).toContain(`On the Library screen (tunes), with the details of ${name} (id `);
  await ui.backdrop();
  await expect(page.locator('#f-name')).toHaveValue(name); // (back where it was)
  // Nothing at the end of the details is left under it.
  await page.locator('.sheet-body').evaluate((b) => { b.scrollTop = b.scrollHeight; });
  const gap = await page.evaluate(() => document.querySelector('#talk').getBoundingClientRect().top - document.querySelector('ws-tune-sheet').getBoundingClientRect().bottom);
  expect(gap).toBeGreaterThan(0);
  await ui.backdrop();
  await ui.tab('today');
  const card = page.locator('.card').first();
  await card.locator('h2').click();
  await ask(2);
  expect(asked[1].join('\n')).toContain(`with the card of ${await card.locator('h2').textContent()} (id `);
  await ui.backdrop();
  await expect(page.locator('#sheet-root.open')).toHaveCount(0);
});

test('a new tune half made isn’t lost to the mic', async ({ page, ui }) => {
  await fakeVoice(page);
  await start(page, ui);
  await ui.tab('tunes');
  await page.click('#add');
  await page.fill('#f-name', 'Half Made');
  await page.click('#talk');
  await expect(mic(page)).toBeVisible();
  await expect.poll(async () => (await ui.saved()).state.items.some((t) => t.name === 'Half Made')).toBe(true);
  await ui.backdrop();
  await expect(page.locator('#f-name')).toHaveValue('Half Made');
});

test('tapping the text field after the mic stops the listening, to type instead', async ({ page, ui }) => {
  await fakeVoice(page);
  await start(page, ui);
  await page.click('#talk');
  await expect(mic(page)).toHaveClass(/\bon\b/);
  await page.click('#chat-text');
  await expect(mic(page)).not.toHaveClass(/\bon\b/);
  expect(await page.evaluate(() => window.listeners)).toBe(0);
});

// A stand-in for Google's text to speech: a short sound for each piece of text it's asked for (kept
// in the list returned). say(body) can answer with something else.
async function fakeGoogle(page, say = () => null) {
  const rate = 8000, n = rate * 0.3, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  const asked = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route('https://texttospeech.googleapis.com/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    const body = JSON.parse(route.request().postData());
    asked.push({ text: body.input.text, voice: body.voice.name, pace: body.audioConfig.speakingRate, key: route.request().headers()['x-goog-api-key'] });
    const other = say(body);
    return route.fulfill(other ? { ...other, headers: cors } : { status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ audioContent: wav.toString('base64') }) });
  });
  return asked;
}
async function setUpGoogle(page, ui) {
  await ui.tab('settings');
  await page.click('[data-open="voice"]');
  await page.fill('#voice-key', 'google-key');
  await page.click('#voice-save');
  await expect(page.locator('[data-voice="Kore"]')).toHaveAttribute('aria-pressed', 'true');
}

test('Google’s voice: set up with a key once it works, chosen by ear, and it reads the replies @narrow', async ({ page, ui }) => {
  await fakeVoice(page);
  await mockReply(page, 'Play **Solar** next. It’s in C minor. Then try B♭ blues.');
  let bad = true;
  const asked = await fakeGoogle(page, () => bad && { status: 400, body: '{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}' });
  await start(page, ui);
  await ui.tab('settings');
  await expect(page.locator('[data-open="voice"]')).toContainText('The phone’s');
  await page.click('[data-open="voice"]');
  await page.fill('#voice-key', 'wrong');
  await ui.expectNoSideScroll();
  await page.click('#voice-save');
  await expect(page.locator('#voice-problem')).toContainText('doesn’t recognize that key');
  bad = false;
  await page.fill('#voice-key', 'google-key');
  await page.click('#voice-save');
  await expect(page.locator('[data-voice="Kore"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-voice="Puck"]');
  await expect.poll(() => asked.at(-1).voice).toBe('en-US-Chirp3-HD-Puck');
  await page.click('#voice-pace [data-v="0.9"]');
  await expect(page.locator('#voice-pace .on')).toHaveText('Slower');
  await expect.poll(() => asked.at(-1).pace).toBe(0.9);
  await expect(page.locator('#voice-used')).toContainText('of 1,000,000 free characters');
  await ui.expectNoSideScroll();
  await ui.backdrop();
  await expect(page.locator('[data-open="voice"]')).toContainText('Google, Puck');

  // And after the app's been closed.
  await page.reload();
  await expect(page.locator('[data-open="voice"]')).toContainText('Google, Puck');
  asked.length = 0;
  await page.click('#talk');
  await page.waitForTimeout(50);
  await page.evaluate(() => window.hear('what next'));
  await mic(page).click();
  await expect(page.locator('#chat-status')).toContainText('Speaking');
  await expect(page.locator('#chat-status')).toHaveCount(0, { timeout: 8000 }); // (all of it played)
  expect(asked.map((a) => a.text).join(' ')).toBe('Play Solar next. It’s in C minor. Then try B flat blues.');
  expect(new Set(asked.map((a) => `${a.key} ${a.voice}`))).toEqual(new Set(['google-key en-US-Chirp3-HD-Puck']));
  expect(await spoken(page)).toEqual([]);
  // Listen, and stopped.
  await page.click('[data-listen]');
  await expect(page.locator('#chat-status')).toContainText('Speaking');
  await page.click('#chat-hush');
  await expect(page.locator('#chat-status')).toHaveCount(0);
  expect(await spoken(page)).toEqual([]);
});

test('when Google’s voice fails partway, the phone’s reads the rest, and it says why', async ({ page, ui }) => {
  await fakeVoice(page);
  await mockReply(page, 'Play Solar next. It’s in C minor. Then try a blues.');
  await fakeGoogle(page, (body) => /C minor/.test(body.input.text) && { status: 403, body: '{"error":{"details":[{"reason":"SERVICE_DISABLED"}]}}' });
  await start(page, ui);
  await setUpGoogle(page, ui);
  await ui.backdrop();
  await page.click('#talk');
  await page.waitForTimeout(50);
  await page.evaluate(() => window.hear('what next'));
  await mic(page).click();
  await expect.poll(async () => (await spoken(page)).join(' ')).toBe('It’s in C minor. Then try a blues.');
  await expect(page.locator('#toast')).toContainText('Using the phone’s voice: Cloud Text-to-Speech isn’t enabled');
  await expect(page.locator('#chat-status')).toContainText('Speaking');
  await page.evaluate(() => window.finishSpeaking());
  await expect(page.locator('#chat-status')).toHaveCount(0);
});

test('the phone’s voice can be chosen again, and Google’s key taken off', async ({ page, ui }) => {
  await fakeVoice(page);
  await mockReply(page, 'Try Solar.');
  const asked = await fakeGoogle(page);
  await start(page, ui);
  await setUpGoogle(page, ui);
  await page.click('[data-voice="phone"]');
  await expect(page.locator('[data-voice="phone"]')).toHaveAttribute('aria-pressed', 'true');
  await ui.backdrop();
  await expect(page.locator('[data-open="voice"]')).toContainText('The phone’s');
  await page.waitForTimeout(300);
  asked.length = 0;
  await page.click('#talk');
  await page.fill('#chat-text', 'what next');
  await page.click('#chat-send');
  await page.click('[data-listen]');
  expect(await spoken(page)).toEqual(['Try Solar.']);
  expect(asked).toEqual([]);
  await ui.backdrop();
  await page.click('[data-open="voice"]');
  page.on('dialog', (d) => d.accept());
  await page.click('#voice-remove');
  await expect(page.locator('#voice-key')).toBeVisible();
});

test('the mic is in the middle of its corner, whatever its size @narrow', async ({ page, ui }) => {
  await ui.start();
  for (const size of [null, 64, 88]) {
    if (size) await page.evaluate((n) => document.documentElement.style.setProperty('--corner', `${n}px`), size);
    const [corner, icon] = [await page.locator('#talk').boundingBox(), await page.locator('#talk svg').boundingBox()];
    const x = corner.x + corner.width - icon.x - icon.width / 2, y = corner.y + corner.height - icon.y - icon.height / 2;
    // As far from the curve as from the two straight sides.
    expect(Math.abs(x - y)).toBeLessThan(0.5);
    expect(Math.abs(corner.width - Math.hypot(x, y) - x)).toBeLessThan(1);
  }
});

test('when the mic stops hearing: the next try starts fresh, it says what’s wrong, and it’s in the file for Claude Code', async ({ page, ui }) => {
  await page.addInitScript(() => {
    // (Its audio session, as on an iPhone; and the file, when it's shared.)
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'playback' } });
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => { window.shared = await files[0].text(); };
  });
  await fakeVoice(page);
  await mockReply(page, 'Try Solar.');
  await start(page, ui);
  const session = () => page.evaluate(() => navigator.audioSession.type);
  const deaf = async () => { await mic(page).click(); await page.waitForTimeout(1600); };
  await page.click('#talk');
  await page.waitForTimeout(1600);
  expect(await session()).toBe('playback'); // (left as it is, while it works)
  await mic(page).click();
  await expect(page.locator('#toast')).toContainText('Didn’t catch that');
  await deaf();
  expect(await session()).toBe('play-and-record');
  await mic(page).click();
  await expect(page.locator('#toast')).toContainText('The mic’s been reset');
  expect(await session()).toBe('auto');
  // The speech service fails as it's sent.
  await deaf();
  await page.evaluate(() => { window.SpeechRecognition.prototype.stop = function () { this.onerror?.({ error: 'network' }); }; });
  await mic(page).click();
  await expect(page.locator('#toast')).toContainText('speech service didn’t answer');
  // One that hears puts it back to normal.
  await deaf();
  await page.evaluate(() => { window.SpeechRecognition.prototype.stop = function () { this.end(); }; window.hear('my secret plan'); });
  await mic(page).click();
  await expect(page.locator('.msg.user')).toHaveText('my secret plan');
  await expect(mic(page)).toBeEnabled();
  await mic(page).click();
  await page.waitForTimeout(100);
  expect(await session()).toBe('auto');
  await ui.backdrop();
  await ui.tab('settings');
  await page.click('[data-open="memory"]');
  await page.locator('#memory-new').fill('A note');
  await page.locator('#memory-new').blur();
  await page.click('#handoff');
  await expect.poll(() => page.evaluate(() => window.shared)).toContain('How the mic has done lately');
  const log = (await page.evaluate(() => window.shared)).split('\n').filter((l) => /^- .*session/.test(l));
  expect(log.map((l) => /Z: ([\w ]+?(?: \(\w+\))?) after/.exec(l)[1])).toEqual(['nothing', 'nothing', 'error (network)', 'heard', 'nothing']);
  expect(log[0]).toContain('session playback');
  expect(log[1]).toContain('mic reset first');
  expect(log.join()).not.toContain('secret');
});
