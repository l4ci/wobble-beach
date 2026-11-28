import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';
import { openPlay } from './menu-entry';

// #1096: headlines shrink on low screens through one shared rule; taller screens keep their size.
const screens: { mode: string; root: string; title: string; content: string; phone: number; locale?: string }[] = [
  { mode: '', root: '#m-sub', title: '.mode-heading .screentitle', content: '.cards', phone: 30 },
  { mode: 'status', root: '#m-online-status', title: '.screentitle', content: '.olwrap', phone: 30 },
  // Match setup is a card (#1441) and the online lobby a board (#1204 T9): their headline is the shared ribbon of #cardwrap, a fixed 24px band.
  { mode: 'online', root: '#cardwrap', title: '.ptitle', content: '#m-online', phone: 24 },
  { mode: 'bot', root: '#cardwrap', title: '.ptitle', content: '#m-step2', phone: 24 },
  { mode: '2p', root: '#cardwrap', title: '.ptitle', content: '#m-step2', phone: 24 },
  { mode: 'tournament', root: '#cardwrap', title: '.ptitle', content: '#m-tour', phone: 24, locale: 'de-DE' },
  { mode: 'tournament', root: '#cardwrap', title: '.ptitle', content: '#m-tour', phone: 24, locale: 'en-US' },
];

for (const s of screens) test.describe(() => {
  if (s.locale) test.use({ locale: s.locale });
  test(`headline fit: ${s.mode || 'play screen'}${s.locale ? ' ' + s.locale : ''} at 360px and 568px height @desktop`, async ({ page }) => {
    await page.addInitScript(p => { (window as unknown as { __preset: object }).__preset = p; }, PRESETS.player);
    await page.addInitScript({ path: 'tests/visual/determinism.js' });
    for (const [width, height] of [[740, 360], [640, 360], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/dist/index.html?wbdebug=1');
      await waitForBuildBoot(page, test.info().timeout);
      await page.evaluate(() => window.__tick(1));
      await openPlay(page);
      // The Online card starts Quick-Match (status) or opens the lobby (online); the other modes are tiles.
      if (s.mode) await page.click(s.mode === 'status' ? '#oc-quick' : s.mode === 'online' ? '#oc-friend' : `.modebtn[data-mode="${s.mode}"]`);
      await finishAnimations(page);
      await page.evaluate(() => document.fonts.ready);
      if (s.mode === 'tournament') {
        // Font/resize observers fit the shared ribbon on a native frame after the viewport changes.
        await expect.poll(() => page.locator('#m-title').evaluate(el => { window.__tick(1); return el.scrollWidth <= el.clientWidth + 1; })).toBe(true);
      }
      const r = await page.locator(s.root).evaluate((root, sc) => {
        const t = root.querySelector(sc.title)!, c = root.querySelector<HTMLElement>(sc.content)!;
        const tb = t.getBoundingClientRect(), cb = c.getBoundingClientRect();
        const titleText = t.querySelector('h1') ?? t;
        return { font: parseFloat(getComputedStyle(t).fontSize), titleBottom: tb.bottom / innerHeight, contentBottom: cb.bottom,
          titleFits: titleText.scrollWidth <= titleText.clientWidth + 1, overflowX: document.documentElement.scrollWidth > innerWidth };
      }, s);
      const at = `${s.mode || 'modes'} ${s.locale ?? ''} ${width}x${height}`;
      console.log('HEADLINE', at, JSON.stringify({ font: r.font, headerShare: +r.titleBottom.toFixed(2) }));
      expect(r.overflowX, at).toBe(false);
      // Setup screens scroll on purpose (header-layout.spec.ts); the play screen's tile surface must end inside the viewport.
      if (!s.mode) expect(r.contentBottom, at).toBeLessThanOrEqual(height + 1);
      if (s.mode === 'tournament') {
        // The existing data-fit ribbon retains the full title at 320px: measured in both engines.
        const expected = width === 320 ? (s.locale === 'de-DE' ? 20.5 : 18) : 24;
        expect(r.font, `${at} exact fitted ribbon size`).toBe(expected);
        expect(r.titleFits, `${at} title fits its ribbon`).toBe(true);
      }
      if (height === 360) {
        expect(r.font, at).toBeLessThanOrEqual(34);
        expect(r.titleBottom, `${at} header share`).toBeLessThan(0.45);
      } else if (s.mode !== 'tournament') {
        expect(r.font, `${at} tall screens keep their size`).toBe(s.phone);
      }
    }
  });
});

async function boot(page: Page, preset: keyof typeof PRESETS, width: number, height: number) {
  await page.addInitScript(p => { (window as unknown as { __preset: object }).__preset = p; }, PRESETS[preset]);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.setViewportSize({ width, height });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, test.info().timeout);
  await page.evaluate(() => window.__tick(1));
}
const fontOf = (page: Page, selector: string) => page.locator(selector).evaluate(el => parseFloat(getComputedStyle(el).fontSize));

test('headline fit: the in-game pause ribbon stays on screen at 360px, 450px and 451px height @desktop', async ({ page }) => {
  await boot(page, 'player', 740, 360);
  await openPlay(page); await page.click('[data-mode="bot"]'); await page.click('#m-play');
  await page.evaluate(() => window.__tick(10)); await page.keyboard.press('Escape'); await finishAnimations(page);
  await page.evaluate(() => document.fonts.ready);
  for (const height of [360, 450, 451]) {
    await page.setViewportSize({ width: 740, height });
    await expect.poll(() => page.evaluate(() => { window.__tick(1); return document.body.clientHeight; })).toBe(height);
    // The pause is a board (#1204): its title is the board ribbon with a fixed size, not a scaled headline.
    const ribbon = (await page.locator('#m-pause .ptitle').boundingBox())!;
    expect(ribbon.y, `pause ribbon 740x${height}`).toBeGreaterThanOrEqual(0);
    expect(ribbon.y + ribbon.height, `pause ribbon 740x${height}`).toBeLessThanOrEqual(height);
    expect(await fontOf(page, '#m-pause .ptitle'), `pause ribbon 740x${height}`).toBeLessThanOrEqual(34);
  }
});

test('headline fit: running-tournament board ribbon stays inside 740x360 and is capped @desktop', async ({ page }) => {
  await boot(page, 'tournament', 740, 360);
  await openPlay(page); await page.click('[data-mode="tournament"]'); await page.click('#t-start');
  await page.evaluate(() => window.__tick(10)); await finishAnimations(page);
  await page.evaluate(() => document.fonts.ready);
  // The bracket is a board (#1204 T7): its title is the board ribbon with a fixed size, not the scaled #t-title headline.
  const ribbon = (await page.locator('#tour .ptitle').boundingBox())!;
  expect(ribbon.y).toBeGreaterThanOrEqual(0);
  expect(ribbon.y + ribbon.height).toBeLessThanOrEqual(360);
  expect(await fontOf(page, '#tour .ptitle')).toBeLessThanOrEqual(34);
});

// The lobby became a board with a fixed ribbon (#1204 T9); Quick-Match status keeps the scaled headline this rule caps.
test('headline fit: boundary, the cap applies at 450px height and not at 451px @desktop', async ({ page }) => {
  await boot(page, 'player', 740, 450);
  await openPlay(page); await page.click('#oc-quick');
  await finishAnimations(page);
  expect(await fontOf(page, '#m-online-status .screentitle')).toBeLessThanOrEqual(34);
  await page.setViewportSize({ width: 740, height: 451 });
  await expect.poll(() => page.evaluate(() => { window.__tick(1); return document.body.clientHeight; })).toBe(451);
  expect(await fontOf(page, '#m-online-status .screentitle')).toBeCloseTo(44.4, 1);
});
