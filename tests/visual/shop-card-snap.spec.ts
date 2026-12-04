import { expect, test, type Page } from '@playwright/test';
import { diffPng } from './compare';
import { SCENARIOS } from './scenarios';
import { buildUrl, openScenario } from './scenario-page';

// #1762: the centred shop card lands on whole CSS pixels at any grid height, so a grid row more leaves the chip row as it was.

const cardOrigin = (page: Page) => page.evaluate(() => {
  const box = document.getElementById('cardwrap')!.getBoundingClientRect();
  return [box.left, box.top];
});

/** Grows the grid by `px`, the way a new release item row does, and lets the layout settle. */
const grow = (page: Page, px: number) => page.evaluate(async height => {
  document.getElementById('shop-grid')!.style.paddingBottom = `${height}px`;
  for (let i = 0; i < 3; i++) await new Promise(r => new ResizeObserver((_, o) => { o.disconnect(); r(null); }).observe(document.body));
}, px);

const chips = (page: Page) => page.locator('#shop-cats').screenshot({ animations: 'allow', caret: 'hide' });

async function openShop(browser: Parameters<typeof openScenario>[0], info: Parameters<typeof openScenario>[1], name: string) {
  const s = SCENARIOS.find(x => x.name === name)!;
  const opened = await openScenario(browser, info, s, buildUrl(s));
  await opened.page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  await opened.page.evaluate(() => document.fonts.ready.then(() => undefined));
  return opened;
}

for (const [name, tag] of [['shop', '@desktop'], ['shop-mobile', '@mobile']] as const) {
  test(`the shop card starts on a whole CSS pixel at any grid height ${tag}`, async ({ browser }, info) => {
    const { context, page } = await openShop(browser, info, name);
    try {
      for (const extra of [0, 1, 2.5, 3.25]) {
        await grow(page, extra);
        await expect.poll(async () => (await cardOrigin(page)).map(v => +(v - Math.round(v)).toFixed(2) + 0), { message: `grid ${extra}px taller` }).toEqual([0, 0]);
      }
    } finally {
      await context.close();
    }
  });
}

test('one more grid row changes no pixel of the shop category chips @desktop', async ({ browser }, info) => {
  const { context, page } = await openShop(browser, info, 'shop');
  try {
    // Since #1894 the tiles keep two name lines, and the full grid nearly fills the card's height cap. Six tiles leave the card room to grow by a row.
    await page.evaluate(() => [...document.querySelectorAll('#shop-grid .shopitem')].slice(6).forEach(el => el.remove()));
    await grow(page, 0);
    const before = await chips(page);
    const top = (await cardOrigin(page))[1]!;
    // One row: a tile of the grid plus the 8px gap. The odd pixel is the case of #1762: it moves the centre by half a pixel.
    const row = await page.evaluate(() => Math.round(document.querySelector('#shop-grid .shopitem')!.getBoundingClientRect().height) + 8);
    for (const height of [row, row + 1]) {
      await grow(page, height);
      expect((await cardOrigin(page))[1], 'the taller card moved up, so the row is really there').toBeLessThan(top - 20);
      // Counted as the pixel compare counts. The panel gradient shifts by one or two colour levels with the card's height; that is below its threshold.
      const { ratio, cluster } = await diffPng(before, await chips(page));
      console.log(`chips after a ${height}px row @${info.project.name}: ratio ${ratio.toFixed(6)} cluster ${cluster.size}`);
      expect.soft({ ratio, cluster: cluster.size }, `a ${height}px row`).toEqual({ ratio: 0, cluster: 0 });
    }
  } finally {
    await context.close();
  }
});
