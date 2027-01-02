import { test, expect } from './app.js';

// What's being practiced now: Start on a card, one thing at a time, and the tools at the top for it.
const card = (page, n) => page.locator('.card').nth(n);
const name = (c) => c.locator('h2').textContent();

test('Start on a card: it’s lit up, its time goes, and the tools are for it; one at a time; Stop goes back to none', async ({ page, ui }) => {
  await page.clock.install({ time: new Date('2026-10-06T10:00:00') });
  await ui.start();
  const a = card(page, 0), b = card(page, 2), lit = page.locator('.card.active'), [first, second] = [await name(a), await name(b)];
  const label = (id) => page.locator(id).getAttribute('aria-label');
  await expect(page.locator('.hd-tool.own')).toHaveCount(0);
  await expect(page.locator('.card .note-chip, .card .rec-chip, .card .tempo-chip')).toHaveCount(0);
  await a.locator('.start-btn').click();
  await expect(lit).toHaveCount(1);
  await expect(page.locator('#pt-end')).toBeVisible(); // (practice has started)
  expect([await label('#today-note'), await label('#today-rec'), await label('#today-metro')]).toEqual([`Note on ${first}`, `Record ${first}`, `Metronome for ${first}`]);
  await expect(page.locator('.hd-tool.own')).toHaveCount(3);
  await page.clock.fastForward(130_000);
  await expect(a.locator('.start-btn')).toHaveText(/^2:[1-4]\d$/);
  await ui.expectNoSideScroll();
  await page.screenshot({ path: test.info().outputPath('active.png') });
  // On other screens, a pill: a tap opens its details.
  await ui.tab('diary');
  await expect(page.locator('.active-pill')).toHaveText(/^2:[1-4]\d$/);
  await page.locator('.active-pill button').click();
  await expect(page.locator('.sheet .title-input')).toHaveValue(first);
  await expect(page.locator('.sheet .start-btn')).toHaveClass(/\bon\b/);
  await ui.backdrop();
  await ui.tab('today');
  await expect(page.locator('.active-pill')).toHaveCount(0);

  // Another: the first stops, with its time.
  await b.locator('.start-btn').click();
  await expect(lit.locator('h2')).toHaveText([second]);
  await expect(a.locator('.spent')).toHaveText('2 min');
  expect(await label('#today-note')).toBe(`Note on ${second}`);
  await page.clock.fastForward(180_000);
  // It goes on through a reload.
  await page.reload();
  await expect(lit.locator('h2')).toHaveText([second]);
  await expect(b.locator('.start-btn')).toHaveText(/^3:[0-4]\d$/);
  // Stop: nothing's going, and it can be marked played.
  await b.locator('.start-btn').click();
  await expect(lit).toHaveCount(0);
  expect(await label('#today-note')).toBe('New note');
  await expect(page.locator('#toast')).toContainText(`${second}: 3 min today`);
  await page.click('#toast button');
  await expect(b).toHaveClass(/\bdone\b/);
  // ✓ on what's going stops it; so does the end of practice.
  await a.locator('.start-btn').click();
  await a.locator('.check').click();
  await expect(lit).toHaveCount(0);
  await a.locator('.start-btn').click();
  await page.click('#pt-end');
  await expect(lit).toHaveCount(0);
});

test('the time on each thing: in Progress, in its history, and put right in the day’s practice time', async ({ page, ui }) => {
  await ui.start();
  const { state } = await ui.saved(), [x, y] = state.plan.items.filter((i) => i.bucket !== 'exercise').map((i) => i.itemId), nameOf = (id) => state.items.find((t) => t.id === id).name;
  await ui.editSavedClosed(`(s) => {
    const at = Date.now() - 3600000, one = (id, itemId, min) => s.times.push({ id, date: s.plan.date, itemId, pid: 'p', start: at, end: at + min * 60000 });
    one('a', '${x}', 12); one('b', '${y}', 25); one('c', '${x}', 3);
    s.log.push({ id: 'l', date: s.plan.date, itemId: '${x}', at, key: null, rating: 'ok', alt: false, shift: null });
  }`);
  await ui.tab('progress');
  await expect(page.locator('#time-each li')).toHaveText([new RegExp(`${nameOf(y)}.*25 min`), new RegExp(`${nameOf(x)}.*15 min`)]);
  await ui.expectNoSideScroll();
  await page.locator('#time-each').screenshot({ path: test.info().outputPath('each.png') });
  await ui.tab('today');
  await page.click('#pt-edit');
  const row = page.locator(`#pt-each [data-on="${y}"] input`);
  await expect(row).toHaveValue('25');
  await ui.expectNoSideScroll();
  await row.fill('10');
  await row.blur();
  await expect(page.locator('#toast')).toContainText(`${nameOf(y)}: 10 min today`);
  await ui.backdrop();
  await ui.tab('progress');
  await expect(page.locator('#time-each li').first()).toContainText(nameOf(x));
  await ui.tab('tunes');
  await page.fill('#q', nameOf(x));
  await page.locator('#tune-list .row').first().click();
  await expect(page.locator('.history-list li').first()).toContainText('15 min');
});

test('started from its details, something not in today’s set goes into it; the metronome goes with what it’s for', async ({ page, ui }) => {
  await ui.start();
  await ui.tab('tunes');
  await page.fill('#q', 'Killer Joe');
  await page.locator('#tune-list .row').first().click();
  await page.click('.sheet .start-btn');
  await expect(page.locator('.in-today')).toBeVisible();
  await ui.backdrop();
  await ui.tab('today');
  await expect(page.locator('.card.active h2')).toHaveText('Killer Joe');
  await page.click('#today-metro');
  await expect(page.locator('.sheet .eyebrow')).toContainText('Killer Joe');
  await page.click('#m-go');
  await ui.backdrop();
  await expect(page.locator('#today-metro')).toHaveClass(/\blive\b/);
  await card(page, 0).locator('.start-btn').click();
  await expect(page.locator('#today-metro')).not.toHaveClass(/\blive\b/);
  // One that's on for nothing in particular is left on, and its button opens it.
  await card(page, 0).locator('.start-btn').click();
  await page.click('#today-metro');
  await page.click('#m-go');
  await ui.backdrop();
  await card(page, 0).locator('.start-btn').click();
  await expect(page.locator('#today-metro')).toHaveClass(/\blive\b/);
  await page.click('#today-metro');
  await expect(page.locator('#m-go span')).toHaveText('Stop');
});
