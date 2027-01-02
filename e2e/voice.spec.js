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

test('the mic is on every screen and over a tune’s details; the assistant hears what was open, and it’s there again after', async ({ page, ui }) => {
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
  const clear = async () => {
    await page.locator('.sheet-body').evaluate((b) => { b.scrollTop = b.scrollHeight; });
    expect(await page.evaluate(() => document.querySelector('#talk').getBoundingClientRect().top - document.querySelector('ws-tune-sheet').getBoundingClientRect().bottom)).toBeGreaterThan(0);
  };
  await clear();
  await ui.onSmallPhone(clear);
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

test('Google’s voice: set up with a key once it works, chosen by ear, and it reads the replies', async ({ page, ui }) => {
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

test('the mic is in the middle of its corner, whatever its size', async ({ page, ui }) => {
  await ui.start();
  const centered = async () => {
    for (const size of [null, 64, 88]) {
      await page.evaluate((n) => document.documentElement.style.setProperty('--corner', n ? `${n}px` : ''), size);
      const [corner, icon] = [await page.locator('#talk').boundingBox(), await page.locator('#talk svg').boundingBox()];
      const x = corner.x + corner.width - icon.x - icon.width / 2, y = corner.y + corner.height - icon.y - icon.height / 2;
      // As far from the curve as from the two straight sides.
      expect(Math.abs(x - y)).toBeLessThan(0.5);
      expect(Math.abs(corner.width - Math.hypot(x, y) - x)).toBeLessThan(1);
    }
  };
  await centered();
  await ui.onSmallPhone(centered);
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

// A stand-in for Gemini: what it was asked, and what it says it heard (answer can be changed).
async function fakeGemini(page, gemini) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  gemini.asked = [];
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    if (gemini.down) return route.abort();
    if (req.headers()['x-goog-api-key'] !== 'gemini-key') return route.fulfill({ status: 400, headers: cors, body: '{"error":{"message":"API key not valid.","details":[{"reason":"API_KEY_INVALID"}]}}' });
    if (req.method() === 'GET') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"name":"models/gemini-3.5-transcribe"}' });
    const body = JSON.parse(req.postData());
    gemini.asked.push({ url: req.url(), ...body });
    if (gemini.fussy && body.generationConfig.audioTranscriptionConfig.mode) return route.fulfill({ status: 400, headers: cors, body: '{"error":{"message":"Unsupported setting"}}' });
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: gemini.says }] } }] }) });
  });
}
async function setUpGemini(page, ui) {
  await ui.tab('settings');
  await page.click('[data-open="listen"]');
  await page.fill('#listen-key', 'gemini-key');
  await page.click('#listen-save');
  await expect(page.locator('#listen-with .on')).toHaveText('Gemini');
}

test('listening with Gemini: set up, tried out, and what’s said to the assistant goes through it', async ({ page, ui }) => {
  const gemini = { says: ' What should I play next? ' };
  await fakeVoice(page);
  await fakeGemini(page, gemini);
  const asked = await mockReply(page, 'Try Solar.');
  await start(page, ui);
  await ui.tab('settings');
  await expect(page.locator('[data-open="listen"]')).toContainText('The phone’s');
  await page.click('[data-open="listen"]');
  await page.fill('#listen-key', 'wrong');
  await ui.expectNoSideScroll();
  await page.click('#listen-save');
  await expect(page.locator('#listen-problem')).toContainText('doesn’t recognize that key');
  await page.fill('#listen-key', 'gemini-key');
  await page.click('#listen-save');
  await expect(page.locator('#listen-with .on')).toHaveText('Gemini');
  await page.click('#listen-try');
  await expect(page.locator('#listen-try')).toHaveText('Done');
  await page.waitForTimeout(1500); // (the fake mic plays a tone)
  await page.click('#listen-try');
  await expect(page.locator('#listen-heard')).toHaveValue('What should I play next?');
  await expect(page.locator('#listen-used')).toContainText('Less than a minute');
  await ui.expectNoSideScroll();
  await ui.backdrop();
  await expect(page.locator('[data-open="listen"]')).toContainText('Gemini');

  // And after the app's been closed. The phone's speech recognition isn't used at all.
  await page.reload();
  await expect(page.locator('[data-open="listen"]')).toContainText('Gemini');
  gemini.asked.length = 0;
  await page.click('#talk');
  await expect(page.locator('#chat-status')).toContainText('Listening');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.listeners)).toBe(0);
  await mic(page).click();
  await expect(page.locator('.msg.user')).toHaveText('What should I play next?');
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0].join('\n')).toContain('<voice>');
  await expect.poll(async () => (await spoken(page)).join(' ')).toBe('Try Solar.');
  const [sent] = gemini.asked, plan = (await ui.saved()).state.plan.items;
  expect(sent.url).toMatch(/gemini-3\.5-transcribe:generateContent$/);
  expect(sent.generationConfig.audioTranscriptionConfig).toMatchObject({ mode: 'SMART', customVocabulary: expect.arrayContaining([(await ui.saved()).state.items.find((t) => t.id === plan[0].itemId).name]) });
  const { mimeType, data } = sent.contents[0].parts[0].inlineData, sound = Buffer.from(data, 'base64');
  expect(mimeType).toBe('audio/wav');
  expect(sound.toString('latin1', 0, 4)).toBe('RIFF');
  expect(sound.readUInt32LE(24)).toBe(16000);
  expect((sound.length - 44) / 32000).toBeGreaterThan(0.8); // (seconds)
});

test('Gemini out of reach: what was said is kept, to try again; a setting it won’t take is left out', async ({ page, ui }) => {
  const gemini = { says: 'Add Solar to today', fussy: true };
  await fakeVoice(page);
  await fakeGemini(page, gemini);
  await mockReply(page, 'Done.');
  await start(page, ui);
  await setUpGemini(page, ui);
  await ui.backdrop();
  gemini.down = true;
  await page.click('#talk');
  await page.waitForTimeout(1500);
  await mic(page).click();
  await expect(page.locator('#chat-status')).toContainText('couldn’t reach Google');
  await expect(page.locator('.msg')).toHaveCount(0);
  gemini.down = false;
  await page.click('#chat-again');
  await expect(page.locator('.msg.user')).toHaveText('Add Solar to today');
  expect(gemini.asked).toHaveLength(2); // (with the settings, then without)
  expect(gemini.asked[1].contents).toEqual(gemini.asked[0].contents);
  await expect(page.locator('#chat-again')).toHaveCount(0);
  // Back to the phone's.
  await ui.backdrop();
  await ui.tab('settings');
  await page.click('[data-open="listen"]');
  await page.click('#listen-with [data-v="phone"]');
  await ui.backdrop();
  await page.click('#talk');
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => window.listeners)).toBe(1);
});

test('silence isn’t sent to Gemini; closing the chat lets the mic go', async ({ page, ui }) => {
  const gemini = { says: 'Thank you.' };
  await fakeVoice(page);
  await fakeGemini(page, gemini);
  await page.addInitScript(() => {
    window.mics = [];
    const get = MediaDevices.prototype.getUserMedia;
    MediaDevices.prototype.getUserMedia = async function (c) { const s = await get.call(this, c); s.getAudioTracks().forEach((t) => { t.enabled = !window.mute; window.mics.push(t); }); return s; };
  });
  await start(page, ui);
  await setUpGemini(page, ui);
  await ui.backdrop();
  await page.evaluate(() => { window.mute = true; });
  await page.click('#talk');
  await page.waitForTimeout(1300);
  await mic(page).click();
  await expect(page.locator('#toast')).toContainText('Didn’t hear anything');
  expect(gemini.asked).toEqual([]);
  await mic(page).click();
  await expect.poll(() => page.evaluate(() => window.mics.length)).toBeGreaterThan(1);
  await ui.backdrop();
  await expect.poll(() => page.evaluate(() => window.mics.every((t) => t.readyState === 'ended'))).toBe(true);
  expect(gemini.asked).toEqual([]);
});

// A mic to talk into: window.talk(secs) makes a noise like speech (no steady note), window.blow(secs) holds one.
async function fakeMic(page) {
  await page.addInitScript(() => {
    window.micsOpened = 0;
    let ctx, out;
    const make = () => {
      ctx ||= new AudioContext();
      ctx.resume();
      out = ctx.createMediaStreamDestination();
      const room = ctx.createBufferSource(), b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), g = ctx.createGain();
      b.getChannelData(0).forEach((_, i, a) => { a[i] = Math.sin(i * i) ; });
      window.noise = b;
      room.buffer = b; room.loop = true; g.gain.value = 0.0008;
      room.connect(g).connect(out); room.start();
      return out.stream;
    };
    window.talk = (secs) => { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = window.noise; s.loop = true; g.gain.value = 0.2; s.connect(g).connect(out); s.start(); s.stop(ctx.currentTime + secs); };
    window.blow = (secs) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sawtooth'; o.frequency.value = 233; g.gain.value = 0.3; o.connect(g).connect(out); o.start(); o.stop(ctx.currentTime + secs); };
    MediaDevices.prototype.getUserMedia = async () => { window.micsOpened++; const s = make(); window.track = s.getAudioTracks()[0]; return s; };
  });
}

test('hands-free: one tap, then turn after turn; playing ends it, and so does saying so', async ({ page, ui }) => {
  const gemini = { says: 'What should I play next?' };
  await fakeVoice(page);
  await fakeMic(page);
  await fakeGemini(page, gemini);
  const asked = await mockReply(page, 'Try Solar.');
  await start(page, ui);
  await setUpGemini(page, ui);
  await ui.backdrop();
  await page.click('#talk'); // (not yet: it's off to start with)
  await expect(page.locator('#chat-status')).toContainText('tap the arrow');
  await page.click('#chat-text');
  await page.check('#chat-hands');
  await ui.expectNoSideScroll();
  await ui.backdrop();
  const opened = await page.evaluate(() => window.micsOpened);
  const status = page.locator('#chat-status');

  await page.click('#talk');
  await expect(status).toContainText('Listening — just talk');
  await page.waitForTimeout(700);
  await page.evaluate(() => window.talk(1));
  await expect(page.locator('.msg.user')).toHaveText('What should I play next?', { timeout: 6000 });
  await expect(status).toContainText('Speaking');
  await expect.poll(() => spoken(page)).toEqual(['Try Solar.']);
  await page.evaluate(() => window.talk(1)); // (what it hears now isn't listened to)
  // What's sent is from just before they started.
  const secs = (i) => (Buffer.from(gemini.asked[i].contents[0].parts[0].inlineData.data, 'base64').length - 44) / 32000;
  expect(secs(0)).toBeGreaterThan(2.4); expect(secs(0)).toBeLessThan(3.9);

  // The reply read, it's their turn again, without a tap, on the same mic.
  gemini.says = 'And after that?';
  await page.waitForTimeout(1000);
  await page.evaluate(() => window.finishSpeaking());
  await expect(status).toContainText('Listening');
  await page.waitForTimeout(400);
  await page.evaluate(() => window.talk(0.8));
  await expect(page.locator('.msg.user')).toHaveCount(2, { timeout: 6000 });
  expect(await page.evaluate(() => window.micsOpened)).toBe(opened + 1);
  // Interrupted, it listens at once. Something it makes nothing of isn't sent, and it goes on listening.
  await expect(status).toContainText('Speaking');
  gemini.says = '';
  await page.click('#chat-hush');
  await expect(status).toContainText('Listening');
  await page.waitForTimeout(400);
  await page.evaluate(() => window.talk(0.8));
  expect(secs(1)).toBeGreaterThan(1.8); expect(secs(1)).toBeLessThan(3.6); // (only its own turn)
  await expect.poll(() => gemini.asked.length, { timeout: 6000 }).toBe(3);
  await expect(status).toContainText('Listening');
  await expect(page.locator('.msg.user')).toHaveCount(2);
  // They start playing.
  await page.waitForTimeout(500);
  await page.evaluate(() => window.blow(2));
  await expect(page.locator('#toast')).toContainText('Heard you playing', { timeout: 5000 });
  await expect(page.locator('#chat-hands')).toBeChecked();
  expect(await page.evaluate(() => window.track.readyState)).toBe('ended');
  expect(gemini.asked).toHaveLength(3);
  // Another, ended by saying so.
  gemini.says = 'Thanks, that’s all.';
  await mic(page).click();
  await expect(status).toContainText('Listening');
  await page.waitForTimeout(600);
  await page.evaluate(() => window.talk(0.8));
  await expect(page.locator('#toast')).toContainText('Stopped listening', { timeout: 6000 });
  await expect(page.locator('#chat-text')).toHaveValue('');
  expect(asked).toHaveLength(2);
});

test('hands-free ends when they type, tap End, close the chat, or Google can’t be reached (and what was said is kept)', async ({ page, ui }) => {
  const gemini = { says: 'Add Solar' };
  await fakeVoice(page);
  await fakeMic(page);
  await fakeGemini(page, gemini);
  await mockReply(page, 'Done.');
  await start(page, ui);
  await setUpGemini(page, ui);
  await page.evaluate(() => localStorage.setItem('woodshed.handsfree', 'on'));
  await page.reload();
  await ui.tab('today');
  const status = page.locator('#chat-status'), live = () => page.evaluate(() => window.track.readyState);
  const go = async () => { await expect(status).toContainText('Listening'); await page.waitForTimeout(100); expect(await live()).toBe('live'); };
  await page.click('#talk');
  await go();
  await page.click('#chat-end');
  expect(await live()).toBe('ended');
  await mic(page).click();
  await go();
  await page.click('#chat-text');
  expect(await live()).toBe('ended');
  await mic(page).click();
  await go();
  gemini.down = true;
  await page.waitForTimeout(500);
  await page.evaluate(() => window.talk(1));
  await expect(status).toContainText('couldn’t reach Google', { timeout: 6000 });
  expect(await live()).toBe('ended');
  gemini.down = false;
  await page.click('#chat-again');
  await expect(page.locator('.msg.user')).toHaveText('Add Solar');
  await page.evaluate(() => window.finishSpeaking());
  await expect(page.locator('#chat-send')).toHaveAttribute('aria-label', 'Send');
  await mic(page).click();
  await go();
  await ui.backdrop();
  expect(await live()).toBe('ended');
});

// The mic as it can go on an iPhone: it's there, but no sound comes (window.deaf: for how many of the next ones opened).
async function deafMic(page) {
  await page.addInitScript(() => {
    window.deaf = 0;
    const get = MediaDevices.prototype.getUserMedia;
    MediaDevices.prototype.getUserMedia = async function (c) { const s = await get.call(this, c); if (window.deaf-- > 0) s.getAudioTracks()[0].enabled = false; return s; };
  });
}

test('the screen stays on while they talk and are read to, and not after', async ({ page, ui }) => {
  await page.addInitScript(() => {
    window.awake = 0;
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { window.awake++; return { release: async () => { window.awake--; }, addEventListener() {} }; } } });
  });
  const gemini = { says: 'Add Solar' }, awake = () => page.evaluate(() => window.awake);
  await fakeVoice(page);
  await fakeMic(page);
  await fakeGemini(page, gemini);
  await mockReply(page, 'Done.');
  await start(page, ui);
  await setUpGemini(page, ui);
  await ui.backdrop();
  expect(await awake()).toBe(0);
  await page.click('#talk');
  await expect(page.locator('#chat-status')).toContainText('Listening');
  await expect.poll(awake).toBe(1);
  await page.evaluate(() => window.talk(1));
  await page.waitForTimeout(1200);
  await mic(page).click();
  await expect(page.locator('#chat-status')).toContainText('Speaking');
  expect(await awake()).toBe(1);
  await page.evaluate(() => window.finishSpeaking());
  await expect.poll(awake).toBe(0);
  await mic(page).click();
  await expect.poll(awake).toBe(1);
  await ui.backdrop();
  await expect.poll(awake).toBe(0);
});

test('hands-free, and no sound comes from the mic: it’s opened again; or else it says so, and it’s in the log', async ({ page, ui }) => {
  const gemini = { says: 'Add Solar' };
  await fakeVoice(page);
  await fakeMic(page);
  await deafMic(page);
  await fakeGemini(page, gemini);
  await mockReply(page, 'Done.');
  await start(page, ui);
  await setUpGemini(page, ui);
  await page.evaluate(() => localStorage.setItem('woodshed.handsfree', 'on'));
  await page.reload();
  const status = page.locator('#chat-status');
  await page.evaluate(() => { window.deaf = 1; });
  await page.click('#talk');
  await expect.poll(() => page.evaluate(() => window.micsOpened), { timeout: 6000 }).toBe(2);
  await page.waitForTimeout(600);
  await expect(status).toContainText('Listening');
  await page.evaluate(() => window.talk(1));
  await expect(page.locator('.msg.user')).toHaveText('Add Solar', { timeout: 6000 });
  // It goes while they're talking: what they'd said is sent, not lost.
  await page.evaluate(() => window.finishSpeaking());
  await expect(status).toContainText('Listening');
  await page.waitForTimeout(400);
  await page.evaluate(() => window.talk(20));
  await page.waitForTimeout(1500);
  await page.evaluate(() => { document.querySelector('ws-assistant').hands.unwire(); });
  await expect(page.locator('.msg.user')).toHaveCount(2, { timeout: 6000 });
  await page.evaluate(() => window.finishSpeaking());
  await page.click('#chat-end').catch(() => {});
  // And it never comes back.
  await page.evaluate(() => { window.deaf = 9; });
  await mic(page).click();
  await expect(page.locator('#toast')).toContainText('The microphone stopped', { timeout: 12_000 });
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem('woodshed.miclog')));
  expect(log.at(-1)).toMatchObject({ by: 'Gemini, hands-free', end: 'mic stopped' });
  expect(log.filter((t) => t.end === 'heard')).toHaveLength(2);
});

test('sending what was said never gets stuck: a recorder that doesn’t stop, or Google not finishing its answer', async ({ page, ui }) => {
  const gemini = { says: 'Add Solar' };
  await fakeVoice(page);
  await fakeMic(page);
  await fakeGemini(page, gemini);
  await mockReply(page, 'Done.');
  await start(page, ui);
  await setUpGemini(page, ui);
  await ui.backdrop();
  const status = page.locator('#chat-status');
  // (An iPhone's recorder that never says it's stopped.)
  await page.evaluate(() => { window.stop = MediaRecorder.prototype.stop; MediaRecorder.prototype.stop = () => {}; });
  await page.click('#talk');
  await expect(status).toContainText('Listening');
  await page.waitForTimeout(800);
  await mic(page).click();
  await expect(status).toContainText('Making out what you said');
  const log = () => page.evaluate(() => JSON.parse(localStorage.getItem('woodshed.miclog')).at(-1));
  expect(await log()).toMatchObject({ end: 'stuck' }); // (so it's there even if the app's closed on it)
  await expect(page.locator('#toast')).toContainText('the recording couldn’t be read', { timeout: 6000 });
  expect(await log()).toMatchObject({ end: 'error', error: 'decode' });
  await expect(mic(page)).toBeEnabled();
  await page.evaluate(() => { MediaRecorder.prototype.stop = window.stop; });
  await mic(page).click();
  await expect(status).toContainText('Listening');
});
