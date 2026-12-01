import { expect, test, type Locator, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

// Supported browsers (#1657, #1659): the menu card needs :has() (base.css `#menu:has(.cv:not([hidden])) .cardwrap`), so
// the game runs in Chromium 105+, Safari 15.4+ and Firefox 121+. Of these, Chromium 105-116 and Safari 15.4-15.6 have no
// subgrid. The lobby rule grid and the selected-item bar with colours (shop and wardrobe) use subgrid, with a fallback under
// `@supports not (grid-template-columns:subgrid)`. Playwright ships only current engines, so these specs rewrite the page's
// CSSOM to act as such a browser: every `grid-template-*: subgrid` declaration is dropped as invalid and the fallback
// block applies. Without :has() the menu card stays hidden, which the last spec pins.
type Missing = 'subgrid' | ':has()';
async function actWithout(root: Locator, missing: Missing): Promise<number> {
  return root.evaluate((_, without) => {
    let changed = 0;
    const fallback = /not\s*\(\s*grid-template-columns\s*:\s*subgrid\s*\)/;
    const walk = (parent: CSSStyleSheet | CSSGroupingRule) => {
      for (let i = parent.cssRules.length - 1; i >= 0; i--) {
        const rule = parent.cssRules[i];
        if (without === 'subgrid' && rule instanceof CSSSupportsRule && fallback.test(rule.conditionText)) {
          const inner = [...rule.cssRules].map(r => r.cssText);
          parent.deleteRule(i);
          for (const text of inner.reverse()) parent.insertRule(text, i);
          changed++;
          continue;
        }
        if (rule instanceof CSSStyleRule) {
          if (without === ':has()' && rule.selectorText.includes(':has(')) { parent.deleteRule(i); changed++; continue; }
          for (const prop of ['grid-template-columns', 'grid-template-rows']) {
            if (without === 'subgrid' && rule.style.getPropertyValue(prop).trim() === 'subgrid') { rule.style.removeProperty(prop); changed++; }
          }
        }
        if (rule instanceof CSSGroupingRule) walk(rule);
      }
    };
    // Two passes, so rules unwrapped from the fallback block are stripped too.
    for (let pass = 0; pass < 2; pass++) for (const sheet of document.styleSheets) walk(sheet);
    void document.body.offsetHeight;
    return changed;
  }, missing);
}

/** Every box inside the root, keyed by its path, so two layouts can be compared one element at a time. */
const boxes = (root: Locator) => root.evaluate(el => Object.fromEntries([el, ...el.querySelectorAll('*')].flatMap((node, i) => {
  const r = node.getBoundingClientRect();
  if (!r.width && !r.height) return [];
  return [[`${i} ${node.tagName.toLowerCase()}${node.id ? '#' + node.id : ''}.${[...node.classList].join('.')}`,
    [r.left, r.top, r.width, r.height].map(v => Math.round(v * 2) / 2).join(',')]];
})));

const lobby = async (page: Page, locale: string, viewport: string) => {
  await page.goto(`/tools/ui-library/index.html?case=online-lobby&verify=off&locale=${locale}&viewport=${viewport}`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  await frame.locator('#ol-rules button').last().click();
  await expect(frame.locator('#ol-custom')).toBeVisible();
  await frame.locator('html').evaluate(() => document.fonts.ready);
  return frame;
};

for (const locale of ['de', 'en', 'fr']) for (const viewport of ['1280x800', '320x568']) {
  test(`online-lobby: without subgrid the rule rows keep the subgrid layout (${locale} ${viewport})`, async ({ page }) => {
    const frame = await lobby(page, locale, viewport);
    const card = frame.locator('#ol-create-card');
    for (const custom of [true, false]) {
      if (!custom) { await page.reload(); await expect(page.locator('#preview-state')).toHaveText('Rendered'); await frame.locator('html').evaluate(() => document.fonts.ready); }
      const modern = await boxes(card);
      expect(await actWithout(frame.locator('html'), 'subgrid')).toBeGreaterThan(0);
      // #ol-custom and the dropdown rows have no box of their own without subgrid; every element they hold keeps its place.
      const without = await boxes(card), gone = Object.keys(modern).filter(k => !(k in without));
      expect(gone.every(k => / div(#ol-custom)?\.(row)?$/.test(k)), `only the wrappers lose their box: ${gone.join(', ')}`).toBe(true);
      expect(without, `${custom ? 'custom' : 'standard'} rules`).toEqual(Object.fromEntries(Object.entries(modern).filter(([k]) => k in without)));
    }
  });
}

// #1683: every bar with the colour strip (wardrobe and shop share it) lays out its caption, strip and buttons on the subgrid.
for (const [id, state, root, strip] of [
  ['wardrobe-foot-line', 'owned-386x534', '.inv-foot', '#inv-vbar'], ['wardrobe-foot-line', 'owned-382x678', '.inv-foot', '#inv-vbar'],
  ['item-bar', 'shop-part-colours-buyable', '#shop-foot', '#shop-colors'], ['item-bar', 'shop-part-colours-seasonal', '#shop-foot', '#shop-colors'],
] as const) {
  test(`${id}: without subgrid the footer with colours keeps its layout (${state})`, async ({ page }) => {
    if (id === 'item-bar') await page.setViewportSize({ width: 386, height: 534 });
    await openVerifiedFrame(page, id, state);
    const foot = page.locator(root);
    const modern = await boxes(foot);
    expect(await actWithout(page.locator('html'), 'subgrid')).toBeGreaterThan(0);
    const without = await boxes(foot);
    // The bar's row has no box of its own without subgrid; every element it holds keeps its place.
    const bar = Object.keys(modern).find(k => k.includes('.item-bar-row'))!;
    expect(without).toEqual(Object.fromEntries(Object.entries(modern).filter(([k]) => k !== bar)));
    const sw = await page.locator(`${strip} .inv-sw`).first().evaluate(el => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.inv-sw') === el;
    });
    expect(sw, 'a tap on a swatch reaches it').toBe(true);
  });
}

test('without :has() the menu card stays hidden, so browsers without it are not supported', async ({ page }) => {
  const frame = await lobby(page, 'de', '1280x800');
  await expect(frame.locator('#cardwrap')).toBeVisible();
  expect(await actWithout(frame.locator('html'), ':has()')).toBeGreaterThan(0);
  await expect(frame.locator('#cardwrap')).toBeHidden();
});
