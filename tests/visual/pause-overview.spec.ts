import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay } from './menu-entry';

for (const lang of ['de', 'en'] as const) test(`pause overview is read-only, wraps long names and returns through Settings (${lang}) @desktop @mobile`, async ({ page }) => {
  const first = 'Alexandria'.repeat(2).slice(0,18), second = 'Maximilian'.repeat(2).slice(0,18);
  const settings = { ...JSON.parse(PRESETS.twoPlayers['bv.settings']), lang, playerNames: [first, second], coopProf: [null, null],
    custom: { on: true, speed: 1.25, sets: 5, points: 21, deuce: false, gravity: 0.55, ball: 1.6, touches: 99 } };
  await page.addInitScript(preset => { (window as unknown as { __preset: object }).__preset = preset;
    const native = window.matchMedia.bind(window);
    window.matchMedia = query => { const result = native(query); if (query === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true }); return result; };
  }, { ...PRESETS.twoPlayers, 'bv.profiles': JSON.stringify(JSON.parse(PRESETS.twoPlayers['bv.profiles']).map((p: object) => ({ ...p, name: first }))), 'bv.settings': JSON.stringify(settings) });
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await openPlay(page); await page.click('[data-mode="2p"]');
  const fine = await page.evaluate(() => matchMedia('(any-pointer:fine)').matches);
  for (const [i, label] of (fine ? ['WASD', '← ↑ →'] : ['Touch', 'Touch']).entries()) {
    await page.locator('#m-slots > .slot').nth(i).locator(':scope > .chips').last().getByRole('button', { name: new RegExp(label) }).click();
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
  await page.keyboard.press('Escape'); await page.click('#p-main');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
});
