import { test as base, expect } from '@playwright/test';

export { expect };

// Shared setup for every test:
// - errors in the page (uncaught exceptions, console errors) fail the test;
// - Math.random is seeded, so the daily set and key picks are the same on every run.
export const test = base.extend({
  pageErrors: [async ({ page }, use) => {
    const errors = [];
    const allowed = [/Failed to load resource/];
    errors.allow = (re) => allowed.push(re);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !allowed.some((re) => re.test(m.text()))) errors.push(m.text());
    });
    await use(errors);
    expect(errors.filter((e) => !allowed.some((re) => re.test(e))), 'errors on the page').toEqual([]);
  }, { auto: true }],

  seededRandom: [async ({ page }, use) => {
    await page.addInitScript(() => {
      let s = 20261006;
      Math.random = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    });
    await use();
  }, { auto: true }],

  // COVERAGE_DIR=…: the page's JS coverage, one file a test (see scripts/e2e-coverage.mjs).
  jsCoverage: [async ({ page }, use, info) => {
    const dir = process.env.COVERAGE_DIR;
    if (dir) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await use();
    if (!dir) return;
    const entries = (await page.coverage.stopJSCoverage()).filter((e) => /\/assets\/.*\.js$/.test(e.url));
    const { writeFileSync, mkdirSync } = await import('node:fs');
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/${info.testId}.json`, JSON.stringify(entries.map(({ url, functions }) => ({ url, functions }))));
  }, { auto: true }],

  ui: async ({ page }, use) => {
    await use(helpers(page));
  },
});

function helpers(page) {
  const ui = {
    // Open the app and get past the first-run instrument picker.
    async start({ instruments = [] } = {}) {
      await page.goto('./');
      for (const i of instruments) await page.click(`.welcome .chip[data-ins="${i}"]`);
      await page.click('#ins-done');
      await expect(page.locator('.card').first()).toBeVisible();
    },
    async tab(name) {
      if (name === 'settings') { // (from Today's header)
        if (!await page.locator('#today-settings').isVisible()) await ui.tab('today');
        await page.click('#today-settings');
        await expect(page.locator('#settings-done')).toBeVisible();
        return;
      }
      await page.locator(`.tab[data-tab="${name}"]`).click();
      await expect(page.locator(`.tab[data-tab="${name}"]`)).toHaveClass(/\bon\b/);
    },
    // Open one of a details sheet's settings (its row) in the panel over the sheet.
    async setting(key) {
      await page.locator(`.sheet [data-open="${key}"]`).click();
      await page.locator('.sub-panel').waitFor();
    },
    async panelDone() {
      await page.locator('.sub-panel .sub-done').click();
      await page.locator('.sub-panel').waitFor({ state: 'detached' });
    },
    // Pick from a details sheet's ⋯ menu.
    async menu(label) {
      await page.click('#item-menu');
      await page.locator('.menu-pop button', { hasText: label }).click();
    },
    // Close the open sheet by tapping outside it.
    async backdrop() {
      await page.evaluate(() => document.querySelector('.sheet-backdrop').click());
      await page.waitForTimeout(350); // closing animation, and any sheet it returns to
    },
    async swipe(locator, dx) {
      await locator.evaluate((el) => el.scrollIntoView({ block: 'center' })); // clear of the sticky header and tools
      await page.waitForTimeout(100);
      const box = await locator.boundingBox();
      // Start near the edge it moves away from, so a long swipe stays on screen.
      const x = box.x + box.width * (dx < 0 ? 0.92 : 0.08), y = box.y + 40;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) await page.mouse.move(x + (dx * i) / 10, y + i * 0.5);
      await page.mouse.up();
      await page.waitForTimeout(400);
    },
    // A card's details: from the card, opened with a tap.
    async details(card) {
      const c = card.first();
      if (await c.getAttribute('aria-expanded') !== 'true') await c.locator('h2').click();
      await c.locator('[data-details]').click();
    },
    // Start what's on a card (if it isn't going already): the tools at the top are for it then.
    async begin(card) {
      const b = card.first().locator('.start-btn');
      if (!await b.evaluate((x) => x.classList.contains('on'))) await b.click();
      await expect(b).toHaveClass(/\bon\b/);
    },
    // Its metronome.
    async metronome(card) {
      await ui.begin(card);
      await page.click('#today-metro');
      await expect(page.locator('#m-bpm')).toBeVisible();
    },
    cardTitles: () => page.locator('.card h2').allTextContents(),
    // The same screen on the narrowest phone (an iPhone SE's size) for a moment: fn looks at it there.
    async onSmallPhone(fn) {
      const size = page.viewportSize(), drawn = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.setViewportSize({ width: 320, height: 568 });
      await drawn();
      try { await fn(); } finally {
        await page.setViewportSize(size);
        await drawn();
      }
    },
    // Nothing goes off the side: not the page, an open sheet or a panel in it. On a phone it's checked at this size
    // and the narrowest phone's, which is how small screens are tested (a whole test isn't run again on one).
    async expectNoSideScroll() {
      const check = async (where) => expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.sheet-body, .sub-panel, .sub-body')]
        .filter((el) => el.scrollWidth > el.clientWidth)
        .map((el) => {
          const edge = el.getBoundingClientRect().left + el.clientWidth;
          const out = [...el.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > edge + 0.5).at(-1);
          return `${el.className || 'the page'} is ${el.scrollWidth} wide in ${el.clientWidth}: ${out?.outerHTML.slice(0, 120)}`;
        })), `off the side ${where}`).toEqual([]);
      await check('at this size');
      if (page.viewportSize().width < 500) await ui.onSmallPhone(() => check('on a small phone'));
    },
    // Saved state, recorded clip ids, and stored pieces of takes, straight from IndexedDB.
    saved: () => page.evaluate(() => new Promise((resolve) => {
      const q = indexedDB.open('woodshed');
      q.onsuccess = () => {
        const t = q.result.transaction(['kv', 'media', 'parts']);
        const s = t.objectStore('kv').get('state');
        const k = t.objectStore('media').getAllKeys();
        const p = t.objectStore('parts').getAllKeys();
        t.oncomplete = () => { resolve({ state: s.result, clipIds: k.result, partKeys: p.result }); q.result.close(); };
      };
    })),
    // Change saved state directly (then reload to see it): fn(state) runs in the page.
    // (Written into the code that's run: the page's own policy doesn't let it run code from text.)
    editSaved: (fn) => page.evaluate(`new Promise((resolve) => {
      const q = indexedDB.open('woodshed');
      q.onsuccess = () => {
        const t = q.result.transaction('kv', 'readwrite');
        const store = t.objectStore('kv');
        const g = store.get('state');
        g.onsuccess = () => { const s = g.result; (${fn})(s); store.put(s, 'state'); };
        t.oncomplete = () => { resolve(); q.result.close(); };
      };
    })`),
    // The same, with the app closed while it's changed (so it can't save over the change as it
    // goes), then opened again.
    async editSavedClosed(fn) {
      await page.waitForTimeout(400); // the day's set, just picked, saved (it's saved 250 ms later)
      await page.goto('./manifest.webmanifest'); // (the same origin, without the app)
      await page.waitForTimeout(300); // its last save, as it closed
      await ui.editSaved(fn);
      await page.goto('./');
    },
  };
  return ui;
}
