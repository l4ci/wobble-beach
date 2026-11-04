import { expect, test, type Locator } from '@playwright/test';

async function fits(locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  const metrics = await locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, viewport: innerWidth, textFits: el.scrollWidth <= el.clientWidth };
  });
  expect(metrics.left).toBeGreaterThanOrEqual(0);
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewport);
  expect(metrics.textFits).toBe(true);
}

for (const lang of ['de', 'en']) test(`regular selectors offer and preserve Bo5 (${lang}) @desktop @mobile`, async ({ page }, info) => {
  if (info.project.name.includes('mobile')) await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(lang => {
    if (!localStorage.getItem('bv.settings')) localStorage.setItem('bv.settings', JSON.stringify({ lang, muted: true, ballChoice: 2 }));
    const native = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const result = native(query);
      if (query === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true });
      return result;
    };
  }, lang);
  await page.goto('/dist/index.html');
  await page.fill('#ob-name', 'Five sets'); await page.click('#ob-go');
  await page.click('#m-playbig'); await page.click('.modebtn[data-mode="bot"]');
  for (const id of ['c-sets', 't-sets', 'ol-sets']) {
    if (id === 't-sets') { await page.click('#m-back'); await page.click('.modebtn[data-mode="tournament"]'); }
    if (id === 'ol-sets') { await page.click('#t-back'); await page.click('.modebtn[data-mode="online"]'); }
    const picker = page.locator(`#${id}`);
    console.log(`MEASURE ${id}: options=${await picker.locator('button').count()}`);
    await expect(picker.locator('button')).toHaveText([lang === 'de' ? '1 Satz' : '1 set', 'Best of 3', 'Best of 5']);
    for (const button of await picker.locator('button').all()) await fits(button);
    const bo5 = picker.getByRole('button', { name: 'Best of 5', exact: true });
    if (info.project.name.includes('mobile')) await bo5.tap(); else await bo5.click();
    await expect(picker.locator('.on')).toHaveText('Best of 5');
    if (id !== 'ol-sets') await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).setsMode)).toBe(5);
  }
  // The regular and Custom drafts remain separate, including while toggling back.
  await page.locator('#ol-rules button').nth(1).click();
  await expect(page.locator('#ol-custom .row').nth(1).locator('.on')).toHaveText(lang === 'de' ? '1 Satz' : '1 set');
  await page.locator('#ol-rules button').first().click();
  await expect(page.locator('#ol-sets .on')).toHaveText('Best of 5');
  await page.reload(); await page.click('#m-playbig'); await page.click('.modebtn[data-mode="bot"]');
  await expect(page.locator('#c-sets .on')).toHaveText('Best of 5');
});
