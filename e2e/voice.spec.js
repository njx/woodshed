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
