import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';

/** #2950: the menu flag of a theme week covers nothing, on any size and in any language, and opens the wardrobe at the week. */
const LANGS = ['da', 'de', 'en', 'es', 'fr', 'it', 'pl', 'tr'];
/** `full`: ball, name and end; else only the ball. */
const SIZES = [
  { width: 390, height: 844, full: true }, { width: 375, height: 667, full: false }, { width: 360, height: 640, full: false }, { width: 320, height: 568, full: false },
  { width: 844, height: 390, full: true }, { width: 740, height: 360, full: false }, { width: 568, height: 320, full: false }, { width: 768, height: 1024, full: true }, { width: 1280, height: 800, full: true },
];

async function openHome(page: Page, date: string, lang = 'de', purist = false): Promise<void> {
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  await seedPage(page, { preset: PRESETS.playerGold }, ({ lang, purist }) => {
    localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings')!), lang, purist }));
  }, { lang, purist });
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#m-playbig')).toBeVisible();
}

for (const lang of LANGS) test(`the flag covers nothing on any size, ${lang} @desktop`, async ({ page }) => {
  await openHome(page, '2027-04-22', lang);
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  for (const { width, height, full } of SIZES) {
    const size = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    await expect(page.locator('#m-week'), size).toBeVisible();
    await expect(page.locator('#m-week-name'), size).toBeVisible({ visible: full });
    await expect.poll(() => page.evaluate(() => {
      const flag = document.getElementById('m-week')!.getBoundingClientRect(), found: string[] = [];
      const check = (name: string, q: DOMRect, gap = 0) => { if (q.width && q.left < flag.right + gap && q.right > flag.left - gap && q.top < flag.bottom + gap && q.bottom > flag.top - gap) found.push(`${name} ${Math.round(q.left - flag.right)}`); };
      document.querySelectorAll('#m-step1 button:not(#m-week), #app-controls button').forEach(b => check(b.id || (b as HTMLElement).dataset.quick || b.className, b.getBoundingClientRect()));
      document.querySelectorAll('#m-brand .logo .L, #m-brand .logo-ball').forEach(l => check(`logo ${l.textContent?.trim()}`, l.getBoundingClientRect(), 2));
      const line = document.createRange(); line.selectNodeContents(document.getElementById('m-main-tagline')!);
      for (const q of line.getClientRects()) check('tagline', q);
      for (const id of ['m-week-name', 'm-week-end']) { const e = document.getElementById(id)!; if (e.scrollWidth > e.clientWidth + 1) found.push(`${id} is cut`); }
      if (flag.left < 0 || flag.bottom > innerHeight) found.push('outside the screen');
      return found;
    }), size).toEqual([]);
  }
});

test('the flag opens the wardrobe at the week @desktop @mobile', async ({ page }) => {
  await openHome(page, '2027-04-22');
  await expect(page.locator('#m-week-end')).toHaveText('bis Sonntag');
  await page.locator('#m-week').click();
  await expect(page.locator('#inv-cats [data-chip="seasons"].on')).toBeVisible();
  await expect(page.locator('#inv-grid [data-part="ball:frogking"]')).toBeVisible();
});

test('the flag says "last day" on Sunday @desktop', async ({ page }) => {
  await openHome(page, '2027-04-25');
  await expect(page.locator('#m-week-end')).toHaveText('letzter Tag');
});

for (const [name, date, purist] of [['the day before', '2027-04-18', false], ['the day after', '2027-04-26', false], ['Purist', '2027-04-22', true]] as const)
  test(`no flag: ${name} @desktop`, async ({ page }) => {
    await openHome(page, date, 'de', purist);
    await expect(page.locator('#m-week')).toBeHidden();
  });
