import { expect, test, type Locator } from '@playwright/test';

/** The home and play screens enter with the `.fly` slide (translateX up to 60 px, 0.58 s). Under load a box read lands mid-slide (#1809). */
async function settledBox(el: Locator): Promise<{ x: number; width: number }> {
  return el.evaluate(async node => {
    const running: Animation[] = [];
    for (let n: Element | null = node; n; n = n.parentElement) running.push(...n.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)));
    await Promise.all(running.map(a => a.finished.catch(() => undefined)));
    const r = node.getBoundingClientRect();
    return { x: r.x, width: r.width };
  });
}

const weekendTranslations = [
  ['de', 'Wochenendbonus', '×2 XP + Gold'],
  ['en', 'Weekend Bonus', '×2 XP + Gold'],
  ['es', 'Bono de fin de semana', '×2 XP + oro'],
  ['it', 'Bonus del fine settimana', '×2 XP + oro'],
  ['pl', 'Bonus weekendowy', '×2 XP + złoto'],
  ['fr', 'Bonus du week-end', '×2 XP + or'],
  ['tr', 'Hafta sonu bonusu', '×2 XP + altın'],
  ['da', 'Weekendbonus', '×2 XP + guld'],
] as const;

for (const [locale, title, rewards] of weekendTranslations) {
  test(`Weekend Bonus translations in ${locale}`, async ({ page }) => {
    for (const id of ['home-active', 'play-active', 'summary-with']) {
      await page.goto(`/tools/ui-library/index.html?case=weekend-bonus-${id}&locale=${locale}&viewport=390x844`);
      await expect(page.locator('#preview-state')).toHaveText('Rendered');
      await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
      const frame = page.frameLocator('iframe[title="Production UI preview"]');
      const label = frame.locator(id === 'summary-with' ? '.awline.weekend b' : '.weekend-bonus strong');
      await expect(label).toHaveText(title);
      if (id !== 'summary-with') await expect(frame.locator('.weekend-bonus > span')).toHaveText(rewards);
      const box = await settledBox(label);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(391);
      await label.screenshot({ path: test.info().outputPath(`${id}-${locale}.png`) });
    }
  });
}

for (const screen of ['home', 'play']) {
  for (const state of ['active', 'inactive', 'purist']) {
    test(`Weekend Bonus ${screen} ${state}`, async ({ page }) => {
      await page.goto(`/tools/ui-library/index.html?case=weekend-bonus-${screen}-${state}&locale=en&viewport=390x844&verify=off`);
      await expect(page.locator('#preview-state')).toHaveText('Rendered');
      const frame = page.frameLocator('iframe[title="Production UI preview"]');
      const notice = frame.locator('.weekend-bonus');
      if (state !== 'active') {
        await expect(notice).toHaveCount(0);
        if (state === 'inactive') {
          // Leave Monday's screen open through Saturday without a navigation/render call.
          await frame.locator('body').evaluate(() => (window as unknown as { __weekendBonusFixture: { advance(ms: number): void } }).__weekendBonusFixture.advance(5 * 24 * 60 * 60 * 1000));
          await expect(notice).toContainText('Weekend Bonus');
        }
        return;
      }
      await expect(notice).toContainText('Weekend Bonus');
      await expect(notice).toContainText('×2 XP + Gold');
      await expect(notice.locator('[data-weekend-countdown]')).toContainText('12');
      await frame.locator('#menu').screenshot({ path: test.info().outputPath(`weekend-${screen}.png`) });
      const box = await settledBox(notice);
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(391);
      await frame.locator('body').evaluate(() => (window as unknown as { __weekendBonusFixture: { advance(ms: number): void } }).__weekendBonusFixture.advance(12 * 60 * 60 * 1000));
      await expect(notice).toHaveCount(0);
    });
  }
}
for (const state of ['with', 'without', 'purist']) {
  test(`Weekend Bonus summary ${state}`, async ({ page }) => {
    await page.goto(`/tools/ui-library/index.html?case=weekend-bonus-summary-${state}&locale=en&viewport=390x844&verify=off`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await expect(frame.locator('#gameover')).toBeVisible();
    if (state !== 'with') { await expect(frame.locator('.awline.weekend')).toHaveCount(0); return; }
    await expect(frame.locator('.awline.weekend')).toHaveText('Weekend Bonus+100 XP · +20 gold');
    await expect(frame.locator('.awtotals')).toHaveText('+200 XP+40 gold');
    await frame.locator('#gameover').screenshot({ path: test.info().outputPath('weekend-summary.png') });
    const bonus = await frame.locator('.awline.weekend').boundingBox();
    const totals = await frame.locator('.awtotals').boundingBox();
    expect(bonus!.y + bonus!.height).toBeLessThanOrEqual(totals!.y);
  });
}

test('Weekend Bonus canonical catalog cases verify all states', async ({ page }) => {
  for (const id of ['home-active', 'home-inactive', 'home-purist', 'play-active', 'play-inactive', 'play-purist', 'summary-with', 'summary-without', 'summary-purist']) {
    await page.goto(`/tools/ui-library/index.html?case=weekend-bonus-${id}`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
    await expect(page.locator('#diagnostics')).toHaveText('');
  }
});
