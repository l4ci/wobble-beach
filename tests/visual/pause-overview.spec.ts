import { seedPage } from './boot-page';
import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { SCENARIOS, finishAnimations } from './scenarios';
import { buildUrl, openScenario } from './scenario-page';
import { waitForRealFrames } from './wait-for-state';
import { openPlay, pickSetupInput } from './menu-entry';
import { editProfiles } from './seed-save';

for (const lang of ['de', 'en'] as const) test(`pause overview is read-only, wraps long names and returns through Settings (${lang}) @desktop @mobile`, async ({ page }) => {
  const first = 'Alexandria'.repeat(2).slice(0,18), second = 'Maximilian'.repeat(2).slice(0,18);
  const settings = { ...JSON.parse(PRESETS.twoPlayers['bv.settings']), lang, playerNames: [first, second], coopProf: [null, null],
    custom: { on: true, speed: 1.25, sets: 5, points: 21, deuce: false, gravity: 0.7, ball: 1.6, touches: 99 } };
  await seedPage(page, { preset: { ...editProfiles(PRESETS.twoPlayers, p => ({ ...p, name: first })), 'bv.settings': JSON.stringify(settings) }, clock: 'deterministic' }, () => {
    const native = window.matchMedia.bind(window);
    window.matchMedia = query => { const result = native(query); if (query === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true }); return result; };
  });
  await page.goto('/dist/index.html?wbdebug=1');
  await openPlay(page); await page.click('[data-mode="2p"]');
  const fine = await page.evaluate(() => matchMedia('(any-pointer:fine)').matches);
  for (const [i, label] of (fine ? ['WASD', '← ↑ →'] : ['Touch', 'Touch']).entries()) {
    await pickSetupInput(page.locator('#m-slots > .slot').nth(i).locator(':scope > .chips').last(), new RegExp(label));
  }
  await page.click('#m-play');
  await page.evaluate(() => window.__tick(10)); await page.keyboard.press('Escape'); await finishAnimations(page);
  const overview = page.locator('#p-overview');
  await expect(overview.locator('strong')).toHaveText([first, second]);
  await expect(overview).toContainText('Best of 5');
  await expect(overview).toContainText('1.25×');
  await expect(overview).toContainText('Turbo');
  await expect(overview).not.toContainText(lang === 'de' ? 'Eigener' : 'Custom');
  for (const text of lang === 'de' ? ['bis 21', 'Egal', 'Mond', 'Riesig', '∞'] : ['to 21', 'Any', 'Moon', 'Huge', '∞']) await expect(overview).toContainText(text);
  await expect(overview.locator('input,select,button,a,[contenteditable]')).toHaveCount(0);
  await expect(page.locator('#p-setup')).toHaveCount(0);
  await expect(overview.locator('.pause-bot')).toHaveCount(0);
  const original = page.viewportSize()!;
  for (const size of [original, { width: 375, height: 800 }, { width: 844, height: 390 }, { width: 1280, height: 240 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await expect.poll(() => page.evaluate(() => { window.__tick(1); return [document.body.clientWidth, document.body.clientHeight]; })).toEqual([size.width, size.height]);
    // The scroll fade's overlays follow a size change through a ResizeObserver, which reports in the next real rendering
    // update. Measured before it, an overlay still has the old size and can reach past the viewport (#2115).
    await waitForRealFrames(page, 1);
    const geometry = await page.evaluate(() => {
      const overview = document.getElementById('p-overview')!, actions = document.querySelector('#m-pause .pause-list')!, content = document.querySelector('#m-pause .board-body')!;
      const a = overview.getBoundingClientRect(), b = actions.getBoundingClientRect();
      return { titleBottom: document.querySelector('#m-pause .ptitle')!.getBoundingClientRect().bottom, contentTop: content.getBoundingClientRect().top + 16, overlap: a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top,
        widths: [overview, content, ...overview.querySelectorAll('strong,dd')].map(el => [el.scrollWidth, el.clientWidth]), actionBounds: [...actions.querySelectorAll('button')].map(el => { const r = el.getBoundingClientRect(); return [r.left, r.right]; }), bodyWidth: document.body.scrollWidth, width: innerWidth };
    });
    expect(geometry.overlap).toBe(false);
    expect(geometry.titleBottom).toBeLessThanOrEqual(geometry.contentTop);
    for (const [left, right] of geometry.actionBounds) { expect(left).toBeGreaterThanOrEqual(0); expect(right).toBeLessThanOrEqual(geometry.width); }
    for (const [scroll, client] of geometry.widths) expect(scroll).toBeLessThanOrEqual(client + 1);
    expect(geometry.bodyWidth).toBeLessThanOrEqual(geometry.width);
  }
  await page.setViewportSize(original);
  await expect.poll(() => page.evaluate(() => { window.__tick(1); return document.body.clientWidth; })).toBe(original.width);
  await page.click('#p-settings');
  await expect(page.locator('#m-settings')).toBeVisible();
  await page.click('#m-settings-back');
  await expect(page.locator('#p-resume')).toBeFocused();
  await expect(overview.locator('strong')).toHaveText([first, second]);
  await page.click('#p-resume'); await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('#menu')).toBeHidden();   // the pause card must not keep the closed menu on screen (#1204)
  await page.keyboard.press('Escape'); await page.click('#p-main'); await page.evaluate(() => window.__tick(2)); await page.click('#go-exit');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
});

/** The board takes the height its content needs (#1204 review): with room, no pause button is cut and nothing scrolls; only a short screen scrolls the body, behind its fade. */
for (const [name, tag, scrolls] of [['pause-custom-portrait', '@mobile', false], ['pause-custom-compact', '@desktop', true]] as const) test(`pause board fits its content, ${name} ${tag}`, async ({ browser }, info) => {
  const s = SCENARIOS.find(x => x.name === name)!;
  const { context, page } = await openScenario(browser, info, s, buildUrl(s));
  try {
    await waitForRealFrames(page, 3);   // the scroll fade follows the resize in a real frame, as before the screenshot
    const g = await page.evaluate(() => {
      const body = document.querySelector<HTMLElement>('#m-pause .board-body')!, foot = document.querySelector<HTMLElement>('#m-pause .board-foot')!;
      const b = body.getBoundingClientRect(), f = foot.getBoundingClientRect();
      const shadow = (el: Element) => Math.max(0, ...[...getComputedStyle(el).boxShadow.matchAll(/(-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px/g)].map(m => Number(m[2]) + Number(m[3])));
      return { scroll: body.scrollHeight, client: body.clientHeight, fade: body.dataset.fade ?? '', bodyTop: b.top, bodyBottom: b.bottom, footTop: f.top, footBottom: f.bottom,
        list: [...body.querySelectorAll('#p-list .btn')].map(el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom + shadow(el) }; }),
        footButtons: [...foot.querySelectorAll('button')].map(el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }) };
    });
    expect(g.footTop, 'the footer sits below the body, never over it').toBeGreaterThanOrEqual(g.bodyBottom - 0.5);
    for (const r of g.footButtons) { expect(r.top).toBeGreaterThanOrEqual(g.footTop); expect(r.bottom).toBeLessThanOrEqual(g.footBottom); }
    if (scrolls) {
      expect(g.scroll).toBeGreaterThan(g.client);
      expect(g.fade.split(' ')).toContain('b');
    } else {
      expect(g.scroll, 'the body does not scroll when the viewport has room').toBeLessThanOrEqual(g.client);
      for (const r of g.list) { expect(r.top).toBeGreaterThanOrEqual(g.bodyTop); expect(r.bottom, 'button and its shadow inside the body').toBeLessThanOrEqual(g.bodyBottom); }
    }
  } finally {
    await context.close();
  }
});
