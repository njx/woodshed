import { test, expect } from './app.js';

// What the iPhone app (ios/) and the page say to each other about versions.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.told = [];
    window.webkit = { messageHandlers: { woodshed: { postMessage: (m) => window.told.push(m) } } };
  });
});
const newVersion = (page) => page.evaluate(() => { window.before = true; dispatchEvent(new Event('woodshed-update')); });
const reloaded = (page) => page.evaluate(() => !window.before);

test('the iPhone app is told once this version has started, and not if it couldn’t', async ({ page, ui, pageErrors }) => {
  await ui.start();
  expect(await page.evaluate(() => window.told)).toEqual(['started']);
  pageErrors.allow(/Could not load saved data|boom/);
  await page.addInitScript(() => { IDBObjectStore.prototype.get = () => { throw new Error('boom'); }; });
  await page.reload();
  await expect(page.locator('.load-error')).toBeVisible();
  expect(await page.evaluate(() => window.told)).toEqual([]);
});

test('a new version the iPhone app has fetched: a reload if nothing’s going on, otherwise offered', async ({ page, ui }) => {
  await ui.start();
  await ui.details(page.locator('.card').first());
  await newVersion(page);
  await expect(page.locator('#toast')).toContainText('A new version of Woodshed is ready');
  await page.waitForTimeout(500);
  expect(await reloaded(page)).toBe(false); // (a sheet's open)
  await ui.backdrop();
  await newVersion(page);
  await expect.poll(() => reloaded(page).catch(() => false)).toBe(true);
  await expect(page.locator('.card').first()).toBeVisible();
});
