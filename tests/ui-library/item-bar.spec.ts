import { expect, test, type Page } from '../support/test';
import { openVerifiedFrame } from './verified-frame';
import { menuScale } from './scale';
import { ITEM_BAR_CONTENTS, ITEM_BAR_SHOWCASE_STATES, ITEM_BAR_WARDROBE_STATES } from '../../tools/ui-library/cases/wardrobe.decl';

// #1683: one selected-item bar for showcase and category. Every state of the item-bar case verifies in its own frame, and (AC-1) the
// two bars of one content type have the same height, the same order of elements and the same type and colours.
test.describe.configure({ mode: 'parallel' });

for (const content of ITEM_BAR_CONTENTS) {
  test(`${content}: every showcase and category state of the item bar verifies in its own frame`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const state of [...ITEM_BAR_SHOWCASE_STATES.map(s => `showcase-${content}-${s}`), ...ITEM_BAR_WARDROBE_STATES.map(s => `wardrobe-${content}-${s}`)]) {
      await openVerifiedFrame(page, 'item-bar', state);
    }
  });
}

type Look = { size: string; weight: string; family: string; color: string; background: string; image: string; opacity: string };
type BarFacts = { height: number; dom: string[]; visual: string[]; name: Look; pill: Look; price: Look; primary: Look };
async function barFacts(page: Page, screen: 'showcase' | 'wardrobe', state: string): Promise<BarFacts> {
  await openVerifiedFrame(page, 'item-bar', `${screen}-${state}`);
  return page.evaluate(box => {
    const bar = document.querySelector<HTMLElement>(box)!;
    const key = (e: Element) => e.classList.contains('item-bar-strip') ? 'strip' : e.classList.contains('item-foot-line') ? 'name line' : 'primary';
    const shown = [...bar.querySelectorAll<HTMLElement>('.item-bar-strip, .item-foot-line, .item-bar-buy')].filter(e => !e.hidden && e.getClientRects().length > 0);
    const visual = [...shown].sort((a, b) => {
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      return Math.round(ra.top) - Math.round(rb.top) || ra.left - rb.left;
    });
    const look = (selector: string): Look => {
      const s = getComputedStyle(bar.querySelector(selector)!);
      return { size: s.fontSize, weight: s.fontWeight, family: s.fontFamily, color: s.color, background: s.backgroundColor, image: s.backgroundImage, opacity: s.opacity };
    };
    return { height: Math.round(bar.getBoundingClientRect().height), dom: shown.map(key), visual: visual.map(key),
      name: look('.item-foot-name .cosmetic-name > b'), pill: look('.item-foot-name .rarity-pill'), price: look('.item-foot-price'), primary: look('.item-bar-buy') };
  }, '#inv-foot.item-bar');
}

for (const [width, height] of [[390, 844], [1280, 800]] as const) {
  for (const content of ITEM_BAR_CONTENTS) {
    test(`AC-1 ${width}x${height} ${content}: showcase and category bars share height, element order, type and colours`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const strip = content === 'part-colours', bar = (height > width ? 90 : 88) + (strip ? height > width ? 52 : 50 : 0);   // upright: 44px targets (#2934); the colours have their own line above the 48px buttons (#3262)
      for (const state of ITEM_BAR_SHOWCASE_STATES) {
        const showcase = await barFacts(page, 'showcase', `${content}-${state}`);
        // The bar's height is read rounded, in window pixels: 84 menu px (90 upright) times the factor (100.8 at 1280x800); the browser draws the 2 px border as whole pixels, so 100 is right there.
        const k = await menuScale(page);
        if (state === 'too-dear') expect.soft(showcase.height, `${state}: room for earning guidance`).toBeGreaterThan(bar * k);
        else if (k === 1) expect.soft(showcase.height, `${state}: one bar height (#1683, PR #1745 review)`).toBe(bar);
        else expect.soft(Math.abs(showcase.height - bar * k), `${state}: one bar height (#1683, PR #1745 review), ${showcase.height} vs ${bar} x ${k}`).toBeLessThan(1);
        // Unowned seasonal samples live only on their showcase tab.
        if (!(ITEM_BAR_WARDROBE_STATES as readonly string[]).includes(state)) continue;
        const wardrobe = await barFacts(page, 'wardrobe', `${content}-${state}`);
        expect.soft(wardrobe.height, `${state}: the wardrobe bar has the showcase's height`).toBe(showcase.height);
        expect.soft(showcase.dom, `${state}: element order`).toEqual(strip ? ['strip', 'name line', 'primary'] : ['name line', 'primary']);
        expect.soft(wardrobe.dom, `${state}: the wardrobe has the showcase's element order`).toEqual(showcase.dom);
        expect.soft(wardrobe.visual, `${state}: the wardrobe has the showcase's visual order`).toEqual(showcase.visual);
        for (const part of ['name', 'pill', 'price', 'primary'] as const) expect.soft(wardrobe[part], `${state}: ${part} font and colours`).toEqual(showcase[part]);
      }
    });
  }
}

// PR #1745 review: the bar never cuts an item name. The longest real name of each game language (from the production labels)
// stands in the bar at 320x568; it wraps and stays whole inside the bar, in both tab contexts.
const LANGS = ['da', 'de', 'en', 'es', 'fr', 'it', 'pl', 'tr'] as const;
type Items = typeof import('../../src/data/items');
type Balls = typeof import('../../src/data/balls');
type Labels = typeof import('../../src/ui/item-label');
for (const locale of LANGS) {
  test(`320x568 ${locale}: the longest item name is never cut in either tab context`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    for (const state of ['showcase-part-colours-buyable', 'showcase-part-plain-buyable', 'wardrobe-part-colours-owned', 'wardrobe-part-plain-buyable']) {
      await openVerifiedFrame(page, 'item-bar', state, 'noon', { locale });
      const facts = await page.evaluate(async () => {
        // The frame is served by Vite, so the production modules load by their source path.
        const load = <T>(path: string): Promise<T> => import(/* @vite-ignore */ path) as Promise<T>;
        const [{ ITEMS }, { BALL_ITEMS }, { itemLabel }] = await Promise.all([load<Items>('/src/data/items.ts'), load<Balls>('/src/data/balls.ts'), load<Labels>('/src/ui/item-label.ts')]);
        const longest = [...ITEMS.map(i => i.id), ...BALL_ITEMS.map(b => b.id)].map(itemLabel).sort((a, b) => b.length - a.length)[0];
        const bar = document.querySelector<HTMLElement>('.item-bar:not([hidden])')!, name = bar.querySelector<HTMLElement>('.item-foot-name .cosmetic-name > b')!;
        name.textContent = longest;
        const n = name.getBoundingClientRect(), b = bar.getBoundingClientRect();
        return { longest, whole: name.scrollWidth <= name.clientWidth + 1 && name.scrollHeight <= name.clientHeight + 1, inside: n.left >= b.left - 0.5 && n.right <= b.right + 0.5 && n.bottom <= b.bottom + 0.5 };
      });
      expect(facts, `${state}: "${facts.longest}"`).toMatchObject({ whole: true, inside: true });
    }
  });
}

// #2165: guidance is visible beside the purchase control, including at the narrowest phone width.
for (const locale of LANGS) {
  test(`earning gold ${locale}: unaffordable showcase and category purchases explain the rewards`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 568 });
    let sharedText: string | null = null;
    for (const screen of ['showcase', 'wardrobe']) {
      await openVerifiedFrame(page, 'item-bar', `${screen}-part-plain-too-dear`, 'noon', { locale });
      const help = page.locator('.item-bar-earning');
      await expect(help).toBeVisible();
      await expect(help).toContainText('+100');
      if (sharedText === null) sharedText = await help.textContent();
      else await expect(help).toHaveText(sharedText);
      await expect(page.locator('.item-bar-buy')).toHaveAttribute('aria-describedby', await help.getAttribute('id') as string);
      const fit = await help.evaluate(el => {
        const r = el.getBoundingClientRect(), bar = el.closest('.item-bar')!.getBoundingClientRect();
        return { wraps: el.scrollWidth <= el.clientWidth + 1, inside: r.left >= bar.left && r.right <= bar.right && r.bottom <= bar.bottom && r.bottom <= innerHeight };
      });
      expect(fit).toEqual({ wraps: true, inside: true });
      if (locale === 'de' && screen === 'showcase') await page.screenshot({ path: testInfo.outputPath('earning-help-mobile.png') });
      await openVerifiedFrame(page, 'item-bar', `${screen}-part-plain-buyable`, 'noon', { locale });
      await expect(page.locator('.item-bar-earning')).toHaveCount(0);
    }
    // #2404: after a purchase the unaffordable bar has no hint, and the disabled button describes nothing.
    await openVerifiedFrame(page, 'item-bar', 'wardrobe-part-plain-too-dear-bought', 'noon', { locale });
    await expect(page.locator('.item-foot-price.short')).toBeVisible();
    await expect(page.locator('.item-bar-buy')).toBeDisabled();
    await expect(page.locator('.item-bar-earning')).toHaveCount(0);
    await expect(page.locator('.item-bar-buy')).not.toHaveAttribute('aria-describedby', /./);
  });
}

test('first-win reward: the result card names the one-time bonus', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openVerifiedFrame(page, 'game-over-awards', 'first-win');
  await expect(page.locator('.award .firstwingold')).toContainText('+100');
  await expect(page.locator('.award .firstwingold')).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('first-win-mobile.png') });
});
