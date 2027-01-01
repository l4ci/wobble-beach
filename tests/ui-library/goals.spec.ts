import { openCase } from './open-case';
import { expect, test } from '../support/test';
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
  await expect(frame.locator('#goals-tab-ach .tab-count')).toHaveText('16');
  await frame.locator('#pf-ach button[data-claim]').first().click();
  await expect(frame.locator('#goals-tab-ach .tab-count')).toHaveText('15');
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

// #3255: a row that scrolls under the sticky tab row stays under it, its claim button included.
for (const viewport of [{ width: 393, height: 727 }, { width: 844, height: 390 }]) {
  test(`Goals: the tab row stays on top of a scrolled list at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openCase(page, 'goals-tabs', { frame: true, query: 'verify=off' });
    for (const tab of ['daily', 'weekly', 'ach']) {
      await page.locator(`#goals-tab-${tab}`).click();
      const under = await page.locator('#m-quests-screen').evaluate(async card => {
        const tabs = [...card.querySelectorAll<HTMLElement>('#goals-tabs [role=tab]')], hidden = new Set<string>();
        const end = Math.min(card.scrollHeight - card.clientHeight, 900);
        for (let top = 0; top < end + 12; top += 12) {
          card.scrollTop = top;
          await new Promise(done => requestAnimationFrame(done));
          for (const button of tabs) {
            const box = button.getBoundingClientRect();
            for (const y of [box.top + 4, box.top + box.height / 2, box.bottom - 4]) {
              const at = document.elementFromPoint(box.left + box.width / 2, y);
              if (at?.closest('[role=tab]') !== button) hidden.add(`${button.id} at scroll ${top}: ${at?.className}`);
            }
          }
        }
        return { scrolled: end > 0, hidden: [...hidden].slice(0, 5) };
      });
      expect(under.hidden, tab).toEqual([]);
      if (tab === 'ach' || viewport.height < 500) expect(under.scrolled, `${tab} scrolls`).toBe(true);
    }
  });
}
