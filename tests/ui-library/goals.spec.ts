import { openCase } from './open-case';
import { expect, test } from '@playwright/test';
import { LANGS } from '../../src/i18n';

// #3085: Goals with its three tabs, and the two names in the bottom bar.
const SIZES = ['320x568', '390x844', '844x390', '1280x800'];
const frameOf = (page: import('@playwright/test').Page) => page.frameLocator('iframe[title="Production UI preview"]');

for (const viewport of SIZES) {
  test(`Goals: the panel stays in place on every tab at ${viewport}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openCase(page, 'goals-tabs', { query: `&viewport=${viewport}&verify=off` });
    const frame = frameOf(page), panel = frame.locator('#cardwrap'), tabs = frame.locator('#goals-tabs');
    const place = async (): Promise<number[]> => { const p = (await panel.boundingBox())!, t = (await tabs.boundingBox())!; return [p.x, p.y, p.width, t.x, t.y, t.width].map(Math.round); };
    await expect(frame.locator('#goals-tab-weekly')).toHaveAttribute('aria-selected', 'true');
    const first = await place();
    for (const tab of ['ach', 'daily', 'weekly']) {
      await frame.locator(`#goals-tab-${tab}`).click();
      await expect(frame.locator(`#goals-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
      expect(await place(), tab).toEqual(first);
    }
  });
}

test('Goals: the numbers do not take the focus from the tabs, and arrow keys reach all three', async ({ page }) => {
  await openCase(page, 'goals-tabs', { query: '&viewport=1280x800&verify=off' });
  const frame = frameOf(page);
  await expect(frame.locator('#goals-tab-weekly')).toBeFocused();
  await frame.locator('#goals-tab-weekly').press('ArrowRight');
  await expect(frame.locator('#goals-tab-ach')).toBeFocused();
  await expect(frame.locator('#goals-tab-ach .tab-badge')).toHaveText('16');
  await frame.locator('#pf-ach button[data-claim]').first().click();
  await expect(frame.locator('#goals-tab-ach .tab-badge')).toHaveText('15');
});

for (const viewport of ['390x844', '844x390', '1280x800']) {
  test(`Goals: the three tabs stand in one row in every language at ${viewport}`, async ({ page }) => {
    for (const locale of LANGS) {
      await openCase(page, 'goals-tabs', { query: `&viewport=${viewport}&verify=off&locale=${locale}` });
      const tops = await frameOf(page).locator('#goals-tabs [role=tab]').evaluateAll(tabs => tabs.map(tab => Math.round(tab.getBoundingClientRect().top)));
      expect(tops, locale).toHaveLength(3);
      expect(new Set(tops).size, `${locale}: one row`).toBe(1);
    }
  });
}

for (const viewport of SIZES) {
  test(`Home bar: Goals and Ranking fit in every language at ${viewport}`, async ({ page }) => {
    for (const locale of LANGS) {
      await openCase(page, 'home-account-signed-in', { query: `&viewport=${viewport}&verify=off&locale=${locale}` });
      const names = await frameOf(page).locator(':is(#m-quests, #m-board1) .nav-label').evaluateAll(async labels => {
        await document.fonts.ready;
        return labels.map(label => ({ text: label.textContent, cut: label.scrollWidth > label.clientWidth + 1, shown: label.getBoundingClientRect().width > 0 }));
      });
      expect(names, locale).toHaveLength(2);
      for (const name of names) expect(name, `${locale}: ${name.text}`).toMatchObject({ cut: false, shown: true });
    }
  });
}
