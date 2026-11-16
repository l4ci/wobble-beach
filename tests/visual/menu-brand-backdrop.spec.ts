import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

async function boot(page: Page) {
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.goto('/dist/index.html');
  await page.locator('#boot-loading').waitFor({ state: 'detached' });   // boot is async (language table, settings): measure the brand only once it has mounted
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
}

const brandState = (page: Page) => page.evaluate(() => {
  const w = document.getElementById('m-brand')!, b = w.querySelector<HTMLElement>('.menu-brand')!;
  const r = b.getBoundingClientRect();
  return { hidden: w.hidden, inert: w.inert, box: [r.left, r.top, r.width, r.height], count: document.querySelectorAll('#m-logo-ball').length };
});

test('logo stays behind the scrim without replaying while home-backed cards open and close @desktop @mobile', async ({ page }, info) => {
  await boot(page);
  await page.evaluate(() => { (window as any).__brandStarts = 0; document.addEventListener('animationstart', e => { if ((e.target as HTMLElement).closest('#m-brand')) (window as any).__brandStarts++; }, true); });
  const home = await brandState(page);
  expect(home.hidden).toBe(false);
  for (const [open, card, close] of [['#m-credits1', '#m-credits', '#m-credits-back'], ['#m-replays1', '#m-replays', '#m-replays-back'], ['#m-ach1', '#m-stats', '#st-back'], ['#settings-button', '#m-settings', '#m-settings-back']] as const) {
    await page.click(open);
    await expect(page.locator(card)).toHaveJSProperty('hidden', false);
    const behind = await brandState(page);
    expect(behind).toMatchObject({ hidden: false, inert: true, count: 1 });
    expect(behind.box).toEqual(home.box);
    await expect(page.locator('#m-brand .menu-version')).toBeVisible();
    await expect(page.locator('#version')).toBeHidden();
    // #menu must not scroll sideways: the rotated logo overflows it by a few px on narrow screens (focus would scroll it)
    expect(await page.evaluate(() => document.getElementById('menu')!.scrollLeft)).toBe(0);
    // the scrim sits above the logo and below the card; the card keeps the hit-test
    const stack = await page.evaluate(card => {
      const c = document.getElementById(card.slice(1))!.getBoundingClientRect();
      const at = (x: number, y: number) => document.elementFromPoint(Math.min(Math.max(x, 1), innerWidth - 1), Math.min(Math.max(y, 1), innerHeight - 1))!;
      const top = at(c.left + c.width / 2, (Math.max(c.top, 0) + Math.min(c.bottom, innerHeight)) / 2); // tall cards scroll inside: aim at the visible part
      const lg = document.querySelector('#m-brand .logo')!.getBoundingClientRect();
      const under = at(lg.left + lg.width / 2, lg.top + lg.height / 2);
      const sc = getComputedStyle(document.getElementById('menu')!, '::before');
      return { cardOnTop: !!top.closest('#cardwrap'), underIsLogo: !!under.closest('#m-brand'), underIsMenuOrCard: under.id === 'menu' || !!under.closest('#cardwrap'),
        scrim: { content: sc.content, bg: sc.backgroundColor, blur: sc.backdropFilter || (sc as any).webkitBackdropFilter, pe: sc.pointerEvents, pos: sc.position } };
    }, card);
    expect(stack, card).toMatchObject({ cardOnTop: true });
    // the logo is covered: nothing in #m-brand receives the hit-test at its centre (the scrim is pointer-events:none, so #menu or the card does)
    expect(stack.underIsLogo).toBe(false);
    expect(stack.underIsMenuOrCard).toBe(true);
    expect(stack.scrim).toMatchObject({ pos: 'absolute', pe: 'none', bg: 'rgba(18, 24, 52, 0.55)' });
    expect(stack.scrim.content).not.toBe('none');
    expect(stack.scrim.blur || 'none').toBe('none');
    await page.click(close);
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect((await brandState(page)).box).toEqual(home.box);
  }
  // animationstart delivery is delayed after the boot freeze in webkit/mobile, so the counter is only exact on desktop chromium; elsewhere the entry animation must stay finished
  if (info.project.name === 'desktop') expect(await page.evaluate(() => (window as any).__brandStarts)).toBe(0);
  else expect(await page.evaluate(() => document.getAnimations().find(a => (a as any).animationName === 'flyL' && (a.effect as any).target.closest('#m-brand'))?.playState)).toBe('finished');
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

// Runs on both layouts: desktop keeps the label at the logo's left edge, the mobile layout centres it above the centred logo.
test('the version sits above the logo at its left edge, once, and clear of logo and subtitle (#931) @desktop @mobile', async ({ page }, info) => {
  await boot(page);
  const g = await page.evaluate(() => {
    const box = (s: string) => { const r = document.querySelector(s)!.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
    return { visible: [...document.querySelectorAll('#version, .menu-version')].filter(e => e.getClientRects().length).length, inBrand: !!document.querySelector('#m-brand .menu-brand > .menu-version'), v: box('.menu-version'), logo: box('.menu-brand .logo'), firstLetter: box('.menu-brand .logo .L'), sub: box('.menu-brand .menu-subtitle') };
  });
  expect(g.visible).toBe(1);
  expect(g.inBrand).toBe(true);
  expect(g.v.b).toBeLessThanOrEqual(g.firstLetter.t + 2);   // the logo's own box is tilted and reaches above the left edge, so compare against its first letter
  expect(g.v.b).toBeLessThan(g.sub.t);
  if (info.project.name.includes('mobile')) expect(Math.abs((g.v.l + g.v.r) / 2 - (g.logo.l + g.logo.r) / 2)).toBeLessThan(24);
  else expect(Math.abs(g.v.l - g.logo.l)).toBeLessThan(24);
});
