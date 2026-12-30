import { expect, test, type Locator, type Page } from '@playwright/test';
import { contrast, parseColor, type Rgb } from '../support/contrast';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';

// Headings and rewards on cream cards use the ink colour, not white outlined letters (#2810). Real screens, computed styles, no pixels compared.

/** Every colour the text can stand on: the backgrounds behind it, blended down to the first opaque one (each gradient stop counts). */
async function surfaces(text: Locator): Promise<Rgb[]> {
  const layers = await text.evaluate(el => {
    const found: string[][] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      found.push(s.backgroundImage.includes('gradient') ? s.backgroundImage.match(/rgba?\([^)]+\)/g)! : [s.backgroundColor]);
    }
    return found;
  });
  const opaque = layers.findIndex(stops => stops.every(c => !c.startsWith('rgba')));
  expect(opaque, 'the text stands on an opaque card').toBeGreaterThanOrEqual(0);
  return layers.slice(0, opaque + 1).reverse()
    .reduce<Rgb[]>((under, stops) => stops.flatMap(c => under.map(u => parseColor(c, u))), [[255, 255, 255]]);
}

async function expectInk(page: Page, selector: string): Promise<void> {
  const texts = await page.locator(selector).filter({ visible: true }).all();
  expect(texts.length, selector).toBeGreaterThan(0);
  for (const text of texts) {
    const { color, stroke } = await text.evaluate(el => ({ color: getComputedStyle(el).color, stroke: getComputedStyle(el).webkitTextStrokeWidth }));
    for (const on of await surfaces(text)) expect(contrast(parseColor(color), on), `${selector} on ${on}`).toBeGreaterThanOrEqual(4.5);
    expect(stroke, `${selector} has no outline`).toBe('0px');
  }
}

const frame = (page: Page, id: string) => openCase(page, id, { frame: true, query: 'verify=off' });

test('the XP amount reads on the local result board; the gold amount keeps its yellow (#2810)', async ({ page }) => {
  await frame(page, 'game-over-awards');
  await expectInk(page, '#gameover .award .plus:not(.gold)');
  await expect(page.locator('#gameover .award .plus.gold').first()).toHaveCSS('color', 'rgb(242, 169, 0)');
});

test('the XP amount reads on the online result board (#2810)', async ({ page }) => {
  await openVerifiedFrame(page, 'online-end-figures', 'win');
  await expectInk(page, '#online-end .award .plus:not(.gold)');
});

for (const id of ['setup-local-two', 'tournament-setup']) {
  test(`the player headings read on their cards: ${id} (#2810)`, async ({ page }) => {
    await frame(page, id);
    await expectInk(page, '.slot .sh');
  });
}

test('the Credits title reads on the panel (#2810)', async ({ page }) => {
  await frame(page, 'credits');
  await expectInk(page, '.credits .big');
});

test('the Play title over the scene stays white with its outline (#2810)', async ({ page }) => {
  await frame(page, 'mode-select');
  const title = page.locator('.screentitle.head').filter({ visible: true });
  await expect(title).toHaveCSS('color', 'rgb(255, 255, 255)');
  expect(await title.evaluate(el => parseFloat(getComputedStyle(el).webkitTextStrokeWidth))).toBeGreaterThan(0);
});

test('the text of a locked career opponent reads, its figure stays pale (#3088)', async ({ page }) => {
  await frame(page, 'career-fresh');
  const rows = page.locator('.career-opp[data-state="locked"]'), texts = rows.locator('.career-who :is(b,.career-boss,.career-meta,.career-state,.career-rules,.career-gold)');
  await expect(rows.locator('.career-look').first()).toHaveCSS('opacity', '0.55');
  const ratios: number[] = [];
  for (const text of await texts.all()) {
    const { color, opacity, own } = await text.evaluate(el => ({ color: getComputedStyle(el).color, opacity: Number(getComputedStyle(el.closest('.career-who')!).opacity), own: getComputedStyle(el).backgroundColor }));
    // The group fades as a whole over its row: text and the fill of the boss mark blend with the row by the same share.
    const fade = (css: string, on: Rgb): Rgb => parseColor(css.replace(/rgba?\(([^,]+,[^,]+,[^,)]+).*\)/, `rgba($1,${opacity})`), on);
    for (const row of await surfaces(text.locator('xpath=ancestor::li')))
      ratios.push(contrast(fade(color, row), own === 'rgba(0, 0, 0, 0)' ? row : fade(own, row)));
  }
  expect(ratios.length).toBeGreaterThan(0);
  test.info().annotations.push({ type: 'contrast', description: `${Math.min(...ratios).toFixed(2)} to ${Math.max(...ratios).toFixed(2)}` });
  expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
});
