import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { sessionJson, stubApi } from '../support/cloud-api';
import { settleHome } from './menu-entry';
import { expectBooted } from './wait-for-state';

// #1090 / #1126: at 320px the bottom-bar entries are narrow; the global button padding must not push the icon off-centre.
test('narrow bottom-bar icons are centred in their buttons @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.playerGold });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/dist/index.html');
  await expectBooted(page);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });   // the bar flies in
  const buttons = page.locator('.home-nav-side > button:visible');
  expect(await buttons.count()).toBeGreaterThan(0);
  for (const button of await buttons.all()) {
    const b = (await button.boundingBox())!, icon = (await button.locator('.dock-icon').boundingBox())!;
    expect(Math.abs(icon.x + icon.width / 2 - (b.x + b.width / 2))).toBeLessThan(0.5);
  }
});

// #2823: the dock is as wide as its entries, and Play stays in the centre of the screen.
type Accounts = 'none' | 'signed-out' | 'signed-in';
async function openDock(page: Page, preset: Record<string, string>, accounts: Accounts, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await seedPage(page, { preset });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (accounts !== 'none') await stubApi(page, { session: () => accounts === 'signed-in' ? sessionJson() : null, rest: 503 });
  await page.goto(`/${accounts === 'none' ? 'dist' : 'dist-cloud'}/index.html`);
  await settleHome(page);
  if (accounts !== 'none') await expect(page.locator('#m-friends1')).toBeVisible();
  return page.locator('.home-nav').evaluate(nav => {
    const css = getComputedStyle(nav), r = nav.getBoundingClientRect(), scale = r.width / (nav as HTMLElement).offsetWidth, border = parseFloat(css.borderLeftWidth) * scale;
    const entries = [...nav.querySelectorAll('button')].map(b => b.getBoundingClientRect()).filter(b => b.width > 0), play = document.getElementById('m-playbig')!.getBoundingClientRect();
    return { entries: entries.length - 1, left: (entries[0].left - r.left - border) / scale, right: (r.right - border - entries.at(-1)!.right) / scale,
      playOffset: play.left + play.width / 2 - innerWidth / 2, dock: css.backgroundImage !== 'none', bar: [r.left, r.width] };
  });
}
for (const [accounts, entries] of [['none', 2], ['signed-out', 4], ['signed-in', 4]] as const) {
  test(`wide dock closes evenly around its ${entries} entries, accounts ${accounts} @desktop`, async ({ page }) => {
    const m = await openDock(page, PRESETS.player, accounts, 1280, 800);
    expect(m).toMatchObject({ entries, dock: true });
    expect(m.left).toBeCloseTo(12, 0); expect(m.right).toBeCloseTo(12, 0);   // the dock padding of 10 and the entry margin of 2
    expect(Math.abs(m.playOffset)).toBeLessThan(0.5);
  });
}
// Purist with the account service keeps Friends and Ranking, one on each side of Play (#3085).
for (const [accounts, entries] of [['none', 0], ['signed-in', 2]] as const) {
  test(`wide Purist has a dock only with entries on both sides, accounts ${accounts} @desktop`, async ({ page }) => {
    const m = await openDock(page, PRESETS.playerPurist, accounts, 1280, 800);
    expect(m).toMatchObject({ entries, dock: entries > 0 });
    expect(Math.abs(m.playOffset)).toBeLessThan(0.5);
  });
}
for (const [width, height] of [[844, 390], [390, 844]] as const) {
  test(`the dock spans a ${width}x${height} phone and only an empty one goes @desktop`, async ({ page }) => {
    expect(await openDock(page, PRESETS.player, 'signed-in', width, height)).toMatchObject({ entries: 4, dock: true, bar: [0, width] });
    expect(await openDock(page, PRESETS.playerPurist, 'signed-in', width, height)).toMatchObject({ entries: 2, dock: true, bar: [0, width] });
    expect(await openDock(page, PRESETS.playerPurist, 'none', width, height)).toMatchObject({ entries: 0, dock: false });
  });
}
