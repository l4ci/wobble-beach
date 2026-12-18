import { bootPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { contrast, parseColor, type Rgb } from '../support/contrast';
import { expectBooted } from './wait-for-state';
import { pickTab } from './wardrobe-tabs';

// Text and control colours against their real backgrounds (#834). Computed styles of the production build, no pixels compared.
const BUILD = '/dist/index.html';
const WHITE: Rgb = [255, 255, 255];
/** Darkest the dimmed scene gets behind a translucent surface: the menu overlay rgba(29,35,64,.45) over black. */
const DIM_FLOOR: Rgb = [13, 16, 29];

async function home(page: Page): Promise<void> {
  await bootPage(page, { preset: PRESETS.player, clock: 'deterministic', url: BUILD + '?wbdebug=1' });
  await page.evaluate(() => window.__tick(5));
  await expectBooted(page);
}

/** Computed text colour and background colour(s) of the element matching `selector`; gradients give every stop. */
async function colours(page: Page, selector: string): Promise<{ text: string; backgrounds: string[]; stroke: string }> {
  return page.locator(selector).first().evaluate(el => {
    const s = getComputedStyle(el), image = s.backgroundImage;
    const backgrounds = image.includes('gradient') ? image.match(/rgba?\([^)]+\)/g)! : [s.backgroundColor];
    return { text: s.color, backgrounds, stroke: s.webkitTextStrokeColor };
  });
}

test('selected chips, switches and danger buttons reach 4.5:1 for their white text (#834) @desktop', async ({ page }) => {
  await home(page);
  await page.click('#settings-button');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  await page.evaluate(() => document.getElementById('cardwrap')!.insertAdjacentHTML('beforeend', '<div class="actions" id="probe"><button class="danger">Delete</button></div>'));
  // [text element, background element]: the switch label is a child of the coloured track.
  for (const [text, surface] of [['#m-settings .chip.on', '#m-settings .chip.on'], ['#m-settings .swt[aria-checked=true] .txt', '#m-settings .swt[aria-checked=true]'], ['#probe .danger', '#probe .danger']]) {
    const t = await colours(page, text), s = await colours(page, surface);
    for (const bg of s.backgrounds) expect(contrast(parseColor(t.text), parseColor(bg)), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  }
});

test('small labels and muted text reach 4.5:1 on their panels (#834) @desktop', async ({ page }) => {
  await home(page);
  await page.click('#settings-button');
  await page.evaluate(() => document.getElementById('cardwrap')!.insertAdjacentHTML('beforeend',
    '<div id="probe"><div class="achr"><small>Hint</small></div><div class="slot"><div class="sl">Input</div></div></div>'));
  for (const selector of ['#probe .achr small']) {
    const c = await colours(page, selector);
    const panel = await colours(page, selector.split(' ')[1].replace(/^/, '#probe '));
    expect(contrast(parseColor(c.text), parseColor(panel.backgrounds[0])), selector).toBeGreaterThanOrEqual(4.5);
  }
  const label = await colours(page, '#probe .slot .sl');
  const slot = await colours(page, '#probe .slot');
  expect(contrast(parseColor(label.text), parseColor(slot.backgrounds[0], DIM_FLOOR)), 'slot label on the dimmest scene').toBeGreaterThanOrEqual(4.5);
  expect(contrast(parseColor(label.text), parseColor(slot.backgrounds[0], WHITE)), 'slot label on white').toBeGreaterThanOrEqual(4.5);

  // The removed shop card's price is now the wardrobe's canonical selected-item price.
  await page.click('#m-settings-back');
  await page.click('#m-inv1');
  await pickTab(page, 'head-top');
  await page.click('#inv-grid [data-part="cap"]');
  await expect(page.locator('#inv-buy-price')).toBeVisible();
  const price = await colours(page, '#inv-buy-price'), foot = await colours(page, '#inv-foot');
  for (const bg of foot.backgrounds) expect(contrast(parseColor(price.text), parseColor(bg)), 'wardrobe price on its footer').toBeGreaterThanOrEqual(4.5);
});

test('the version in Settings reads on the panel it sits on (#834) @desktop', async ({ page }) => {
  await home(page);
  // The home shows the version above the logo again (#1232); Settings keeps its About row.
  await expect(page.locator('.menu-version')).toHaveCount(1);
  await page.click('#settings-button');
  await expect(page.locator('#settings-version')).toBeVisible();
  const c = await colours(page, '#settings-version');
  const panel = await colours(page, '#cardwrap');   // the sand panel: ink text against each stop of its gradient
  for (const bg of panel.backgrounds) expect(contrast(parseColor(c.text), parseColor(bg)), `version on ${bg}`).toBeGreaterThanOrEqual(4.5);
  await expect(page.locator('#settings-version')).toHaveCSS('opacity', '1');
});
