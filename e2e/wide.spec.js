import { test, expect } from './app.js';
import { connect, message } from './claude.js';

// On a desktop: the tabs down the side, what's opened in a panel beside the screen (which stays in
// use), and the chat in a column of its own.
test.use({ isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1440, height: 860 } });

const tab = (page, name) => page.locator(`.tab[data-tab="${name}"]`);
const title = (page) => page.locator('#f-name');
const row = (page, name) => page.locator('#tune-list .row', { hasText: name }).first();
const card = (page, n) => page.locator('.card:not(.b-exercise)').nth(n);

test('what’s opened shows beside the screen, and another click changes it', async ({ page, ui }) => {
  await ui.start();
  await expect(page.locator('.panel-empty')).toBeVisible();
  for (const n of [0, 1]) {
    const name = await card(page, n).locator('h2').textContent();
    await card(page, n).locator('h2').click();
    await expect(title(page)).toHaveValue(name);
    await expect(page.locator('.card[data-shown] h2')).toHaveText([name]);
  }
  const [list, panel] = [await page.locator('#view').boundingBox(), await page.locator('.sheet').boundingBox()];
  expect(panel.x).toBeGreaterThanOrEqual(list.x + list.width - 1);
  await page.locator('.card.b-exercise h2').first().click();
  await expect(page.locator('.sheet ws-exercise-sheet')).toBeVisible();
  await expect(page.locator('.card.b-exercise[data-shown]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel-empty')).toBeVisible();
  await expect(page.locator('[data-shown]')).toHaveCount(0);
});

test('a change on the screen shows in the details beside it, and the other way round', async ({ page, ui }) => {
  await ui.start();
  await tab(page, 'tunes').click();
  await row(page, 'Autumn Leaves').click();
  await page.locator('.sheet button', { hasText: 'Focus' }).click();
  await expect(page.locator('.chip[data-f="focus"] .count')).toHaveText('1');
  // Taken out of the set from its card: its details say so.
  await tab(page, 'today').click();
  await card(page, 0).locator('h2').click();
  await expect(page.locator('.sheet')).toContainText('In today’s set');
  await ui.swipe(card(page, 0), -330);
  await expect(page.locator('.sheet')).toContainText('Add to today’s set');
  await page.locator('#toast button', { hasText: 'Undo' }).click(); // (they stay open, as they were)
  await expect(page.locator('.sheet')).toContainText('In today’s set');
  // …and still go with the tune: a change to it shows.
  const off = page.locator('#item-status button', { hasText: 'Off' });
  await off.click();
  await expect(off).toHaveClass(/\bon\b/);
});

test('leaving a note or a new tune for something else keeps it', async ({ page, ui }) => {
  await ui.start();
  await tab(page, 'tunes').click();
  await page.click('#add');
  await title(page).fill('Half Made');
  await row(page, 'Autumn Leaves').click();
  await expect(title(page)).toHaveValue('Autumn Leaves');
  await tab(page, 'today').click();
  await page.click('#today-note');
  await page.fill('#n-text', 'Half written');
  await card(page, 0).locator('h2').click();
  await expect(title(page)).toBeVisible();
  await expect.poll(async () => {
    const { state } = await ui.saved();
    return [state.items.filter((t) => t.name === 'Half Made').length, state.diary.map((e) => e.text)];
  }).toEqual([1, ['Half written']]);
});

test('deleting a tune closes its details', async ({ page, ui }) => {
  page.on('dialog', (d) => d.accept());
  await ui.start();
  await tab(page, 'tunes').click();
  await row(page, 'Autumn Leaves').click();
  await ui.menu('Delete tune');
  await expect(page.locator('.panel-empty')).toBeVisible();
  await expect(page.locator('#count')).toHaveText('');
  await expect(page.locator('#q')).toHaveAttribute('placeholder', 'Search 300 tunes');
});

test('the chat has a column of its own, and hears what’s open now', async ({ page, ui }) => {
  const asked = [];
  await page.route('https://api.anthropic.com/**', async (route) => {
    asked.push(JSON.stringify(route.request().postDataJSON().messages));
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: message([{ type: 'text', text: 'Done.' }], 'end_turn') });
  });
  await ui.start();
  await connect(page); // (the mic)
  await expect(page.locator('#chat-dock')).toBeVisible();
  await expect(page.locator('.sheet')).toHaveCount(0); // (asking for the key is over)
  await tab(page, 'tunes').click();
  await row(page, 'Autumn Leaves').click(); // (opened after the chat was)
  await page.fill('#chat-text', 'tell me about this one');
  await page.keyboard.press('Enter');
  await expect(page.locator('.bot-text')).toHaveText('Done.');
  expect(asked[0]).toContain('with the details of Autumn Leaves (id ');
  await expect(title(page)).toHaveValue('Autumn Leaves');
  const [panel, chat] = [await page.locator('.sheet').boundingBox(), await page.locator('#chat-dock').boundingBox()];
  expect(chat.x).toBeGreaterThanOrEqual(panel.x + panel.width - 1);
  await page.click('#rail-ask');
  await expect(page.locator('#chat-dock')).toBeHidden();
  await expect(title(page)).toHaveValue('Autumn Leaves');
  await page.click('#rail-ask');
  await expect(page.locator('#chat-text')).toBeFocused();
  await expect(page.locator('.bot-text')).toHaveText('Done.'); // (the same chat)
});

test('every screen fits, from a small window to a big one', async ({ page, ui }) => {
  await ui.start();
  for (const width of [700, 900, 1100, 1300, 1900]) {
    await page.setViewportSize({ width, height: 800 });
    for (const t of ['tunes', 'diary', 'progress', 'today']) {
      await tab(page, t).click();
      await ui.expectNoSideScroll();
    }
    if (width >= 900) {
      await tab(page, 'settings').click();
      await expect(page.locator('h1')).toHaveText('Settings');
      await ui.expectNoSideScroll();
    }
  }
});

test('how it looks @visual', async ({ page, ui }) => {
  test.skip(!!process.env.CI, 'screenshots are compared locally (see visual.spec.js)');
  await page.clock.setFixedTime(new Date('2026-10-06T09:00:00'));
  await ui.start();
  const shot = async (name) => { await page.waitForTimeout(500); await expect(page).toHaveScreenshot(`wide-${name}.png`, { maxDiffPixelRatio: 0.002 }); };
  await page.locator('.card').first().locator('h2').click();
  await shot('today');
  await tab(page, 'tunes').click();
  await row(page, 'Autumn Leaves').click();
  await shot('library');
  await tab(page, 'progress').click();
  await shot('progress');
});
