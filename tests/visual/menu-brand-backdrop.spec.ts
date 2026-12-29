import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

async function boot(page: Page) {
  await seedPage(page, { preset: PRESETS.player });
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
  for (const [open, card, close] of [['#settings-button #settings-credits', '#m-credits', '#m-credits-back'], ['#m-replays1', '#m-replays', '#m-replays-back'], ['#m-quests', '#m-quests-screen', '#quest-close'], ['#settings-button', '#m-settings', '#m-settings-back']] as const) {
    for (const step of open.split(' ')) await page.click(step);   // the credits open from the settings (#1233)
    await expect(page.locator(card)).toHaveJSProperty('hidden', false);
    if (card === '#m-credits') {
      // This fixture has never read Credits: open() legitimately awards Credits Watcher.
      // Its dismissible button can cover the logo, so handle that foreground interaction
      // before checking which menu layer receives hits after the notice is gone.
      const notice = page.locator('#toast > button.toast-item').filter({ hasText: /Credits Watcher|Abspann-Gucker/ });
      await expect(notice).toBeVisible();
      await expect(notice.locator('.ic svg[aria-hidden="true"]')).toHaveCount(1);
      expect(await notice.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }), 'the Credits achievement is a real interactive popup').toBe(true);
      await notice.click();
      await expect(notice).toHaveCount(0);
    }
    const behind = await brandState(page);
    expect(behind).toMatchObject({ hidden: false, inert: true, count: 1 });
    expect(behind.box).toEqual(home.box);
    // A screen in the menu style hides the logo while its panel is open (#3074); it keeps its place for the way back.
    for (const part of ['.logo', '.menu-subtitle']) await expect(page.locator(`#m-brand ${part}`)).toBeVisible({ visible: card !== '#m-settings' && card !== '#m-quests-screen' });
    await expect(page.locator('#m-brand .menu-version')).toHaveCount(1);   // the version stays above the logo (#1232)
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
        hit: { tag: under.tagName, id: under.id, classes: under.getAttribute('class'), text: under.textContent?.trim().slice(0, 160) },
        notices: [...document.querySelectorAll('#toast .toast-item')].map(el => el.textContent),
        scrim: { content: sc.content, bg: sc.backgroundColor, blur: sc.backdropFilter || (sc as any).webkitBackdropFilter, pe: sc.pointerEvents, pos: sc.position } };
    }, card);
    expect(stack, card).toMatchObject({ cardOnTop: true });
    // the logo is covered: nothing in #m-brand receives the hit-test at its centre (the scrim is pointer-events:none, so #menu or the card does)
    expect(stack.underIsLogo).toBe(false);
    expect(stack.underIsMenuOrCard, JSON.stringify({ card, hit: stack.hit, notices: stack.notices })).toBe(true);
    expect(stack.scrim).toMatchObject({ pos: 'absolute', pe: 'none', bg: 'rgba(18, 24, 52, 0.55)' });
    expect(stack.scrim.content).not.toBe('none');
    expect(stack.scrim.blur || 'none').toBe('none');
    await page.click(close);
    if (card === '#m-credits') {   // Close goes back through the history to the settings that opened the credits
      await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
      await page.click('#m-settings-back');
    }
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    // The close X can sit over a home rail icon (Credits at 393x727): the parked pointer then opens that icon's tooltip, which covers the next opener.
    await page.mouse.move(0, 0);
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

// Runs on both layouts. The version shows again above the logo (#1232); the page-level #version stays hidden and Settings keeps its line.
test('the brand shows the version above the logo, then logo and tagline (#931, #1232) @desktop @mobile', async ({ page }) => {
  await boot(page);
  const g = await page.evaluate(() => {
    const box = (s: string) => { const r = document.querySelector(s)!.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
    return { pageVersion: document.getElementById('version')!.getClientRects().length, version: box('.menu-brand .menu-version'), versionText: document.querySelector('.menu-brand .menu-version')!.textContent, build: document.getElementById('version')!.textContent,
      logo: box('.menu-brand .logo'), sub: box('.menu-brand .menu-subtitle'), text: document.querySelector('.menu-brand .menu-subtitle')!.textContent!.trim(), vw: innerWidth };
  });
  expect(g.pageVersion, 'the page-level label stays hidden').toBe(0);
  expect(g.versionText).toBe(g.build);
  expect(g.version.w).toBeGreaterThan(0);
  expect(g.version.t + g.version.h / 2, 'the version sits above the logo\'s middle').toBeLessThan(g.logo.t + g.logo.h / 2);
  expect(g.logo.w).toBeGreaterThan(0);
  expect(g.text.length).toBeGreaterThan(0);
  expect(g.sub.t, 'the tagline sits below the logo').toBeGreaterThanOrEqual(g.logo.t);
  // The Lobby centres the brand under the top bar on both layouts (it used to sit at the logo's left edge on desktop).
  expect(Math.abs((g.logo.l + g.logo.r) / 2 - g.vw / 2), 'logo centred').toBeLessThan(24);
  expect(Math.abs((g.sub.l + g.sub.r) / 2 - g.vw / 2), 'tagline centred').toBeLessThan(24);
});
