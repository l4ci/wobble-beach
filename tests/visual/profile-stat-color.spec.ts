import { seedPage } from './boot-page';
import { expect, test } from '../support/test';
import { PRESETS } from './presets';
import { settleHome } from './menu-entry';

// #3076, rule for number tiles in docs/ui-library.md: a number nobody can tap has no dark lower edge; it is plain ink, not the yellow of #464.
test('the numbers on My profile are plain ink on tiles without a lower edge @desktop', async ({ page }) => {
  await page.goto('/dist/index.html');
  await seedPage(page, { preset: PRESETS.playerPlayed, clear: true, now: true });
  await page.reload();
  await settleHome(page);
  await page.click('#m-profile1'); await page.click('#pm-me');
  const tiles = page.locator('#pf-stats .st-tile');
  await expect(tiles).toHaveCount(12);   // three highlights, and all nine numbers on the other tab (#3258)
  const css = await tiles.evaluateAll(all => all.map(el => {
    const box = getComputedStyle(el), num = getComputedStyle(el.querySelector('b')!);
    return { shadow: box.boxShadow, edges: new Set([box.borderTopWidth, box.borderBottomWidth, box.borderLeftWidth]).size, color: num.color, stroke: num.webkitTextStrokeWidth };
  }));
  for (const tile of css) expect(tile).toEqual({ shadow: 'none', edges: 1, color: 'rgb(29, 35, 64)', stroke: '0px' });
});
