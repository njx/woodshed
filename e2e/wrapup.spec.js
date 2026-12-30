import { test, expect } from './app.js';

// The wrap-up at the end of a session, and the next day's set that follows from it.

const wrap = (page, name) => page.locator('.wrap-list li', { hasText: name });
// A day goes by: everything saved is a day older.
const nextDay = (ui) => ui.editSavedClosed((s) => {
  const back = (x) => { const [y, m, n] = x.split('-').map(Number); const t = new Date(y, m - 1, n - 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
  for (const e of [...s.log, ...s.diary, ...s.wraps, ...s.sessions, s.plan]) e.date = back(e.date);
});

test('ending practice wraps up: filled in, changed with a tap, and the next set follows it @narrow', async ({ page, ui }) => {
  await ui.start();
  await expect(page.locator('#wrap-up')).toHaveCount(0); // (nothing played yet)
  const names = [];
  for (let i = 0; i < 4; i++) {
    const card = page.locator('.card:not(.done)').first();
    names.push(await card.locator('h2').textContent());
    await card.locator('.check').click();
  }
  await page.click('#pt-end');
  await expect(page.locator('.wrap-list li')).toHaveCount(4);
  await expect(page.locator('.wrap-name b')).toHaveText(names);
  for (const n of names) await expect(wrap(page, n).locator('.seg .on')).toHaveCount(1);
  await expect(wrap(page, names[0]).locator('small')).not.toBeEmpty();
  await ui.expectNoSideScroll();
  // One for a rest, one again, one left out for good.
  await wrap(page, names[0]).locator('button', { hasText: 'Rest' }).click();
  await expect(wrap(page, names[0]).locator('.seg .on')).toHaveText('Rest');
  await wrap(page, names[1]).locator('button', { hasText: 'Again' }).click();
  await wrap(page, names[2]).locator('.icon-btn').click();
  await page.locator('.menu-pop button', { hasText: 'Leave it out' }).click();
  await expect(wrap(page, names[2]).locator('small')).toHaveText('Left out');
  await page.fill('#w-note', 'Slower on the bridge');
  await page.click('#w-done');
  await expect(page.locator('#last-time')).toHaveCount(0); // (for next time, not now)
  await expect.poll(async () => (await ui.saved()).state.diary.map((e) => e.text)).toEqual(['Slower on the bridge']);

  await nextDay(ui);
  await expect(page.locator('#last-time')).toContainText('Slower on the bridge');
  const titles = await ui.cardTitles();
  expect(titles).toContain(names[1]);
  expect(titles).not.toContain(names[0]);
  expect(titles).not.toContain(names[2]);
  await expect(page.locator('.card', { has: page.locator('h2', { hasText: names[1] }) }).locator('.bucket')).toHaveText('Day 2');
  await page.click('#last-time-done');
  await expect(page.locator('#last-time')).toHaveCount(0);
});

test('without the timer, Wrap up is under the set; opened again, it has what you said', async ({ page, ui }) => {
  await ui.start();
  const card = page.locator('.card').first();
  const name = await card.locator('h2').textContent();
  await ui.swipe(card, 160);
  await page.click('#wrap-up');
  await wrap(page, name).locator('button', { hasText: 'Next week' }).click();
  await ui.backdrop();
  await page.reload();
  await page.click('#wrap-up');
  await expect(wrap(page, name).locator('.seg .on')).toHaveText('Next week');
  await wrap(page, name).locator('.icon-btn').click();
  await page.locator('.menu-pop button', { hasText: 'Leave it out' }).click();
  await wrap(page, name).locator('[data-put-back]').click();
  await expect(wrap(page, name).locator('.seg .on')).toHaveText('Next week'); // (put back, as it was)
});

test('Wrap up stops the practice timer', async ({ page, ui }) => {
  await ui.start();
  await page.locator('.card .check').first().click(); // (which starts it)
  await expect(page.locator('#pt-end')).toBeVisible();
  await page.click('#wrap-up');
  await expect(page.locator('.wrap-list li')).toHaveCount(1);
  await expect.poll(async () => (await ui.saved()).state.timing).toBe(null);
  await ui.backdrop();
  await expect(page.locator('#pt-start')).toBeVisible();
});
