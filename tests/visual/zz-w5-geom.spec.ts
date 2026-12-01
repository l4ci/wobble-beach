import { test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';
test.use({ locale: 'de-DE' });
test('w5 tooltip geometry probe @desktop', async ({ page }, info) => {
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.playerGold);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist/index.html'); await expectBooted(page); await page.evaluate(() => document.fonts.ready);
  const rows: unknown[] = [];
  for (const [w, h] of [[1280, 800], [393, 727], [320, 568], [568, 320], [844, 240], [1280, 260]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [w, h]);
    await page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished)));
    for (const id of ['m-replays1', 'm-news-icon', 'settings-button']) {
      const b = page.locator(`#${id}`); if (!(await b.isVisible())) continue;
      await b.focus();
      rows.push(await page.evaluate(id => {
        const t = document.querySelector<HTMLElement>('.icon-tooltip:not([hidden])'), r = t?.getBoundingClientRect(), a = document.getElementById(id)!.getBoundingClientRect();
        const vis = t ? getComputedStyle(t).visibility : 'none';
        const side = !r ? 'none' : r.bottom <= a.top ? 'above' : r.top >= a.bottom ? 'below' : r.right <= a.left ? 'left' : r.left >= a.right ? 'right' : 'overlap';
        return { vp: `${innerWidth}x${innerHeight}`, id, vis, side, x: r && Math.round(r.x), y: r && Math.round(r.y), w: r && Math.round(r.width), h: r && Math.round(r.height) };
      }, id));
      await page.keyboard.press('Escape'); await b.evaluate((n: HTMLElement) => n.blur());
    }
  }
  writeFileSync(`${process.env.W5_OUT}-${info.project.name}.json`, JSON.stringify(rows));
});
