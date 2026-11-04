import { basename, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

test.use({ locale: 'en-US' });

async function settle(page: Page): Promise<void> {
  await page.locator('#m-main-tagline').waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
}

async function readable(page: Page, selector: string): Promise<void> {
  const copy = page.locator(selector);
  await expect(copy).toBeVisible();
  const bounds = await copy.evaluate(el => {
    const r = el.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom,
      width: innerWidth, height: innerHeight, fits: el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
      textFits: text.left >= r.left - 1 && text.right <= r.right + 1 && text.top >= r.top - 1 && text.bottom <= r.bottom + 1 };
  });
  expect(bounds.fits).toBe(true);
  expect(bounds.textFits).toBe(true);
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(bounds.width);
  expect(bounds.top).toBeGreaterThanOrEqual(0);
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.height);
}

for (const [random, en, de] of [
  [0, 'only for experienced LAN gamers', 'nur für erfahrene LAN-Gamer'],
  [0.3, 'like crack, but free', 'wie Crack, nur gratis'],
  [0.5, 'can’t stop won’t stop', 'kann nicht aufhören, will nicht aufhören'],
  [0.99, 'gg wp ez', 'gg wp ez'],
] as const) {
  test(`selected menu copy stays stable and translates (${random}) @desktop @mobile`, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
    const fonts = join(import.meta.dirname, 'fonts');
    await page.route(/^https:\/\/fonts\.googleapis\.com\/css2/, route => route.fulfill({
      path: join(fonts, 'fonts.css'), contentType: 'text/css', headers: { 'access-control-allow-origin': '*' },
    }));
    await page.route('**/__fonts__/*', route => route.fulfill({
      path: join(fonts, basename(new URL(route.request().url()).pathname)), contentType: 'font/woff2',
      headers: { 'access-control-allow-origin': '*' },
    }));
    await page.addInitScript(({ preset, random }) => {
      for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
      Math.random = () => random;
    }, { preset: PRESETS.player, random });
    await page.goto('/dist/index.html');
    await settle(page);
    const tagline = page.locator('#m-main-tagline');
    await expect(tagline).toHaveText(en);
    await readable(page, '#m-main-tagline');
    // Any later accidental reroll must pick a different message.
    await page.evaluate(random => { Math.random = () => random < 0.5 ? 0.99 : 0; }, random);
    const overlaps = await tagline.evaluate(el => {
      const r = el.getBoundingClientRect();
      return [...document.querySelectorAll('#m-step1 button')].flatMap(button => {
        const b = button.getBoundingClientRect();
        return !b.width || !b.height || r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom ? [] : [{ id: button.id, copy: r.toJSON(), button: b.toJSON() }];
      });
    });
    expect(overlaps).toEqual([]);
    const playBefore = await page.locator('#m-playbig').boundingBox();
    // A setting update rerenders the main menu, while a language change reapplies DOM i18n.
    await page.click('#m-settings1');
    await page.locator('#c-lang').getByRole('button', { name: 'Deutsch', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await page.click('#m-settings-back');
    await settle(page);
    await expect(tagline).toHaveText(de);
    await readable(page, '#m-main-tagline');
    await page.click('#m-settings1');
    await page.locator('#c-lang').getByRole('button', { name: 'English', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.click('#m-settings-back');
    await settle(page);
    await expect(tagline).toHaveText(en);
    expect(await page.locator('#m-playbig').boundingBox()).toEqual(playBefore);
    await page.click('#m-playbig');
    await settle(page);
    await expect(page.locator('#m-mode-subtitle')).toHaveText('… or not if you’ve got something better to do.');
    await readable(page, '#m-mode-subtitle');
    const heading = await page.locator('#m-sub .screentitle').evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      const b = document.getElementById('m-sub-back')!.getBoundingClientRect();
      return { clear: r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom, title: r.toJSON(), back: b.toJSON() };
    });
    expect(heading.clear, JSON.stringify(heading)).toBe(true);
    const subtitle = await page.locator('#m-mode-subtitle').boundingBox();
    const cards = await page.locator('#m-sub .cards').boundingBox();
    expect(subtitle!.y + subtitle!.height).toBeLessThanOrEqual(cards!.y);
    await page.click('#m-sub-back');
    await settle(page);
    await expect(tagline).toHaveText(en);
    await page.click('#m-settings1');
    await page.locator('#c-lang').getByRole('button', { name: 'Deutsch', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await page.click('#m-settings-back');
    await page.click('#m-playbig');
    await settle(page);
    await expect(page.locator('#m-mode-subtitle')).toHaveText('… oder auch nicht, wenn du was Besseres vorhast.');
    await readable(page, '#m-mode-subtitle');
    await page.locator('.modebtn[data-mode="bot"]').click();
    await expect(page.locator('#m-play')).toBeVisible();
  });
}
