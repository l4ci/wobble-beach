import { openCase as navigateCase } from './open-case';
import { expect, test, type Locator, type Page } from '@playwright/test';

// #1720: the save choice on the beach board. The ribbon cut "Anderen Spielstand löschen?" on a phone; the ribbon now says
// "Konto" and the step title heads the body, where it wraps. Every language, both steps, phone to desktop.
const LOCALES = ['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da'] as const;
const VIEWPORTS = [[320, 568], [390, 844], [1280, 800], [844, 390]] as const;

/** True when the element shows its whole text on its lines: no ellipsis, no clipped overflow. */
const notClipped = (el: Locator) => el.evaluate(e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight);
/** True when the whole button shows inside the visible box of the scrolling body or the footer, not under the footer. */
const shown = (el: Locator) => el.evaluate(e => {
  const r = e.getBoundingClientRect(), box = e.closest('.board-body, .board-foot')!.getBoundingClientRect();
  return r.height > 0 && r.top >= box.top - .5 && r.bottom <= box.bottom + .5 && r.top >= 0 && r.bottom <= innerHeight;
});

/**
 * `scroll`: the 320x568 phone stacks the cards below the fold, and the guest-gold note's extra line needs a short scroll on a
 * short landscape phone; everywhere else the step buttons show without scrolling.
 */
async function expectStep(page: Page, label: string, buttons: string[], scroll: boolean) {
  const ribbon = page.locator('#save-conflict .board > .ptitle > h1'), heading = page.locator('#save-conflict .sc-heading');
  await expect(ribbon, `${label}: ribbon`).toBeVisible();
  expect(await notClipped(ribbon), `${label}: ribbon "${await ribbon.textContent()}" is clipped`).toBe(true);
  await expect(heading, `${label}: step headline`).toBeVisible();
  expect(await notClipped(heading), `${label}: headline "${await heading.textContent()}" is clipped`).toBe(true);
  for (const selector of buttons) {
    const button = page.locator(`#save-conflict ${selector}`);
    if (scroll) await button.scrollIntoViewIfNeeded();
    expect(await shown(button), `${label}: ${selector} is hidden`).toBe(true);
  }
}

for (const [width, height] of VIEWPORTS) {
  test(`save conflict: ribbon and step title fit and the step buttons show in every language at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const [kase, locale] of LOCALES.flatMap(l => [['save-conflict', l], ['save-conflict-economy-live', l]] as const)) {
      await navigateCase(page, kase, { frame: true, query: `&state=selection&locale=${locale}&verify=off` });
      await expect(page.locator('#save-conflict[open] [data-keep="other"]')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      if (kase === 'save-conflict-economy-live') {
        const note = page.locator('#save-conflict .sc-note');
        await expect(note).toBeVisible();
        expect(await notClipped(note), `${locale}: guest import note is clipped`).toBe(true);
      }
      await expectStep(page, `${kase} ${locale} ${width}x${height} selection`, ['[data-keep="local"]', '[data-keep="other"]', '[data-act="later"]'], width === 320 || (kase === 'save-conflict-economy-live' && height < 500));
      await page.locator('#save-conflict [data-keep="other"]').click();
      await expect(page.locator('#save-conflict [data-act="confirm"]')).toBeVisible();
      await expectStep(page, `${kase} ${locale} ${width}x${height} confirm`, ['[data-act="back"]', '[data-act="confirm"]'], false);
    }
  });
}
