import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

// #322: in Stats & Achievements the profile widget straddles the popup's top edge, drawn above the card.
test('stats: profile widget overlaps the popup top edge @desktop', async ({ page }) => {
  await page.goto('/dist/index.html');
  await page.evaluate((preset) => { localStorage.clear(); for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.reload();
  await page.click('#m-profile1');
  await page.click('#pf-stats-open');
  const head = (await page.locator('#pf-head').boundingBox())!;
  const card = (await page.locator('#cardwrap').boundingBox())!;
  expect(head.y, 'widget starts above the card top').toBeLessThan(card.y);
  expect(head.y + head.height, 'widget reaches into the card').toBeGreaterThan(card.y);
  const topmost = await page.evaluate(() => {
    const h = document.getElementById('pf-head')!.getBoundingClientRect();
    return document.elementFromPoint(h.left + h.width / 2, h.top + h.height / 2)?.closest('#pf-head') !== null;
  });
  expect(topmost, 'widget is drawn above the card').toBe(true);
});
