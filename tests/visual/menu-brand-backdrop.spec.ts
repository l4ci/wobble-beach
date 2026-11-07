import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

async function boot(page: Page) {
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.goto('/dist/index.html');
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
}

const brandState = (page: Page) => page.evaluate(() => {
  const w = document.getElementById('m-brand')!, b = w.querySelector<HTMLElement>('.menu-brand')!;
  const r = b.getBoundingClientRect();
  return { hidden: w.hidden, inert: w.inert, box: [r.left, r.top, r.width, r.height], count: document.querySelectorAll('#m-logo-ball').length };
});

test('logo stays behind the scrim without replaying while home-backed cards open and close @desktop', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => { (window as any).__brandStarts = 0; document.addEventListener('animationstart', e => { if ((e.target as HTMLElement).closest('#m-brand')) (window as any).__brandStarts++; }, true); });
  const home = await brandState(page);
  expect(home.hidden).toBe(false);
  for (const [open, card, close] of [['#m-replays1', '#m-replays', '#m-replays-back'], ['#m-ach1', '#m-profile', '#pf-back'], ['#settings-button', '#m-settings', '#m-settings-back']] as const) {
    await page.click(open);
    await expect(page.locator(card)).toHaveJSProperty('hidden', false);
    const behind = await brandState(page);
    expect(behind).toMatchObject({ hidden: false, inert: true, count: 1 });
    expect(behind.box).toEqual(home.box);
    // the scrim sits above the logo and below the card; the card keeps the hit-test
    const stack = await page.evaluate(card => {
      const c = document.getElementById(card.slice(1))!.getBoundingClientRect();
      const top = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)!;
      const lg = document.querySelector('#m-brand .logo')!.getBoundingClientRect();
      const under = document.elementFromPoint(lg.left + lg.width / 2, lg.top + lg.height / 2)!;
      return { cardOnTop: !!top.closest('#cardwrap'), logoReachable: !!under.closest('#m-brand') };
    }, card);
    expect(stack.cardOnTop).toBe(true);
    await page.click(close);
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect((await brandState(page)).box).toEqual(home.box);
  }
  expect(await page.evaluate(() => (window as any).__brandStarts)).toBe(0);
});

test('Settings → Account keeps the logo; cards from setup have none @desktop', async ({ page }) => {
  await boot(page);
  await page.click('#settings-button');
  await expect(page.locator('#m-brand')).toHaveJSProperty('hidden', false);
  await page.click('#m-settings-back');
  await page.click('#m-playbig'); await finishAnimations(page);
  await page.click('#settings-button');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-brand')).toHaveJSProperty('hidden', true);
});
