import { expect, test, type Page } from '@playwright/test';
import { openCase } from './open-case';

// The one menu style (#3074), first on Settings; the rules are in docs/ui-library.md.
const TABS = ['general', 'input', 'display', 'sound'] as const;
const open = async (page: Page, width: number, height: number, locale = 'de') => {
  await page.setViewportSize({ width, height });
  await openCase(page, 'settings-default', { frame: true, query: `&locale=${locale}&verify=off` });
};

for (const [width, height] of [[1280, 800], [390, 844], [844, 390]] as const) {
  test(`Settings keeps its place on every tab and its controls follow the rules at ${width}x${height}`, async ({ page }) => {
    await open(page, width, height);
    const tops: number[] = [];
    for (const tab of TABS) {
      await page.click(`#settings-tab-${tab}`);
      const facts = await page.evaluate(tab => {
        const panel = document.getElementById(`s-${tab}`)!, css = (el: Element) => getComputedStyle(el);
        const shown = (selector: string) => [...panel.querySelectorAll<HTMLElement>(selector)].filter(el => el.offsetParent);
        return {
          top: document.getElementById('cardwrap')!.getBoundingClientRect().top,
          heights: [...shown('.btn, .chip, .dd-btn, .strip'), document.getElementById('settings-tabs')!].map(el => el.offsetHeight),
          corners: shown('.menu-card').map(el => css(el).borderTopLeftRadius), shadows: shown('.menu-card').map(el => css(el).boxShadow),
          fonts: [...new Set(shown('.card-row .rl').map(el => css(el).fontFamily.split(',')[0].replaceAll('"', '')))],
          blue: shown('.chip.on, .swt[aria-checked=true], .strip-opt[aria-pressed=true]').map(el => css(el).backgroundColor),
          loose: shown('.row').filter(el => !el.closest('.menu-card')).length,
          wide: document.getElementById('m-settings')!.scrollWidth - document.getElementById('m-settings')!.clientWidth,
        };
      }, tab);
      tops.push(facts.top);
      expect(new Set(facts.heights), tab).toEqual(new Set([40]));
      expect(new Set(facts.corners), tab).toEqual(new Set(['16px']));
      expect(new Set(facts.shadows), tab).toEqual(new Set(['none']));
      expect(facts.fonts, tab).toEqual(['Fredoka']);
      for (const colour of facts.blue) expect(colour, tab).toBe('rgb(39, 117, 214)');
      expect([facts.loose, facts.wide], tab).toEqual([0, 0]);
    }
    expect(new Set(tops).size, tops.join()).toBe(1);
  });
}

for (const [locale, width] of [['de', 390], ['en', 390], ['fr', 320]] as const) {
  test(`the four Settings tabs show their whole names in ${locale} at ${width}px`, async ({ page }) => {
    await open(page, width, 844, locale);
    const tabs = await page.locator('#settings-tabs [role=tab]').evaluateAll(all => all.map(el => ({ top: el.getBoundingClientRect().top, cut: el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > el.parentElement!.getBoundingClientRect().right })));
    expect(tabs.map(tab => tab.cut)).toEqual([false, false, false, false]);
    if (width === 390) expect(new Set(tabs.map(tab => tab.top)).size, 'one row').toBe(1);
  });
}
