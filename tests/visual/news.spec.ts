import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

const BUILD = '/dist/index.html';
const ENTRY = 'hello-world';   // the first post; its date is 2026-11-08, so every test pins "now" two days later

async function boot(page: Page, hash = '') {
  await page.clock.setFixedTime(new Date('2026-11-10T12:00:00Z'));
  await page.addInitScript(preset => {
    if (localStorage.getItem('bv.identities')) return;   // keep read state across reloads
    for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v);
  }, PRESETS.player);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BUILD}${hash}`);
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
}
const hidden = (page: Page, sel: string) => page.locator(sel).evaluate(el => (el as HTMLElement).hidden);
const hash = (page: Page) => page.evaluate(() => location.hash);

test.describe('desktop panel', () => {
  test.use({ locale: 'en-US' });
  test('lists the newest entries and keeps clear of the home elements @desktop', async ({ page }) => {
    await boot(page);
    await expect(page.locator('#m-news-icon')).toBeHidden();
    // Pad to the three entries the panel shows once more posts exist.
    await page.evaluate(() => { const li = document.querySelector('#m-news-list li')!; li.after(li.cloneNode(true), li.cloneNode(true)); });
    await expect(page.locator('.news-item')).toHaveCount(3);
    const overlaps = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const panel = box('.news-panel');
      return ['.menu-brand', '.menu-subtitle', '.stack', '.dock', '.credlink'].filter(s => {
        const r = box(s);
        return r.left < panel.right && r.right > panel.left && r.top < panel.bottom && r.bottom > panel.top;
      });
    });
    expect(overlaps).toEqual([]);
    await expect(page.locator('.news-item time').first()).toHaveText('Nov 8, 2026');
    await expect(page.locator('.news-item b').first()).toHaveText('Hello world, hello beach');
  });

  test('panel entries follow the dock in tab order @desktop', async ({ page }) => {
    await boot(page);
    const order = await page.evaluate(() => {
      const all = [...document.querySelectorAll('#m-step1 button')];
      return { dock: all.indexOf(document.getElementById('m-ach1')!), item: all.indexOf(document.querySelector('.news-item')!) };
    });
    expect(order.item).toBeGreaterThan(order.dock);
  });

  test('opens the article, steps, closes with Escape and keeps the fragment in sync @desktop', async ({ page }) => {
    await boot(page);
    await page.click('.news-item');
    await expect(page.locator('#m-news')).toBeVisible();
    await expect(page.locator('#m-news-headline')).toHaveText('Hello world, hello beach');
    await expect(page.locator('#m-news-body a')).toHaveAttribute('target', '_blank');
    expect(await hash(page)).toBe(`#/news/${ENTRY}`);
    await expect(page.locator('#m-news-prev')).toBeDisabled();
    await expect(page.locator('#m-news-next')).toBeDisabled();   // a single entry: both ends
    await page.keyboard.press('Escape');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
  });

  test('Close returns home and Tab stays inside the overlay @desktop', async ({ page }) => {
    await boot(page);
    await page.click('.news-item');
    await page.locator('#m-news-back').focus();
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('#m-news'))).toBe(true); }
    await page.click('#m-news-back');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
  });

  test('loading with the fragment opens that entry over home; an unknown one opens nothing @desktop', async ({ page }) => {
    await boot(page, `#/news/${ENTRY}`);
    await expect(page.locator('#m-news')).toBeVisible();
    await expect(page.locator('#m-news-headline')).toHaveText('Hello world, hello beach');
    expect(await hidden(page, '#m-brand')).toBe(false);   // home stays the origin
    await page.click('#m-news-back');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
    await page.goto(`${BUILD}#/news/nope`);
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hidden(page, '#m-news')).toBe(true);
  });

  test('purist mode keeps the panel @desktop', async ({ page }) => {
    await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.playerPurist);
    await page.goto(BUILD);
    await expect(page.locator('.news-panel')).toBeVisible();
  });
});

test.describe('phone icon and unread badge', () => {
  test.use({ locale: 'en-US' });
  test('icon replaces the panel, shows the unread count and clears once opened @mobile', async ({ page }) => {
    await boot(page);
    await expect(page.locator('.news-panel')).toBeHidden();
    const icon = page.locator('#m-news-icon');
    await expect(icon).toBeVisible();
    await expect(page.locator('#m-news-badge')).toHaveText('1');
    await expect(icon).toHaveAttribute('aria-label', 'News, 1 unread');
    const [i, b] = await page.evaluate(() => [document.getElementById('m-news-icon')!, document.querySelector('.menu-brand')!].map(e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }));
    expect(i.l).toBeLessThan(i.r); expect(i.t).toBeLessThan(40);
    expect(i.r).toBeLessThan(b.r);
    await icon.click();
    await expect(page.locator('#m-news')).toBeVisible();
    await page.click('#m-news-back');
    await expect(page.locator('#m-news-badge')).toBeHidden();
    await expect(icon).toHaveAttribute('aria-label', 'News');
    await page.reload();
    await expect(page.locator('#m-news-badge')).toBeHidden();   // the read state is per device and survives reload
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).newsRead)).toEqual([ENTRY]);
  });

  test('entries older than 7 days raise no badge @mobile', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-15T00:00:00Z'));
    await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
    await page.goto(BUILD);
    await expect(page.locator('#m-news-icon')).toBeVisible();
    await expect(page.locator('#m-news-badge')).toBeHidden();
  });
});

test('compact landscape swaps the panel for the icon without touching the logo @desktop', async ({ page }) => {
  await boot(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('.news-panel')).toBeHidden();
  const [i, b] = await page.evaluate(() => [document.getElementById('m-news-icon')!, document.querySelector('.menu-brand .logo .L')!].map(e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }));
  expect(i.r <= b.l + 2 || i.b <= b.t).toBe(true);   // vs the first letter: the rotated logo box itself is wider
});
