import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

// #1116: every card closes on the real panel (`.cardwrap.is-closing`), by every way out, with the ribbon and padding the player last saw.
// Animations are ON. The result of each walk is printed as `EXIT card via path: ...` for the PR body.
// Runs in all four projects (chromium and webkit, desktop and mobile): Back goes through the history, which differs per engine.
test.use({ locale: 'en-US' });

async function boot(page: Page, preset: Record<string, string> = PRESETS.player) {
  await page.clock.setFixedTime(new Date('2026-11-16T12:00:00Z'));
  await page.addInitScript(p => { for (const [k, v] of Object.entries(p)) localStorage.setItem(k, v); }, preset);
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
}
/** The admin card needs the cloud build and an admin session; its statistics fail on purpose, the card itself still opens. */
async function bootAdmin(page: Page) {
  await page.clock.setFixedTime(new Date('2026-11-16T12:00:00Z'));
  await page.addInitScript(p => { for (const [k, v] of Object.entries(p)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/account') return route.fulfill({ json: { accountId: 'server-account', isAdmin: true, email: 'p@example.com', csrfToken: 'csrf' } });
    if (path.startsWith('/api/admin/')) return route.fulfill({ status: 500, json: {} });
    return route.fulfill({ status: 200, json: {} });
  });
  await page.goto('/dist-cloud/index.html');
  await page.locator('#boot-loading').waitFor({ state: 'detached' });
  await finishAnimations(page);
}
const settle = async (page: Page, id: string) => {
  await expect(page.locator(`#${id}`)).toHaveJSProperty('hidden', false);
  await finishAnimations(page);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));   // a frame passes between opening and closing, as for a player
  // A card that loads (admin statistics) changes height until its content has arrived: read the box once two reads agree.
  let previous = -1;
  await expect.poll(async () => { const now = await page.evaluate(() => document.getElementById('cardwrap')!.offsetHeight); const same = now === previous; previous = now; return same; }, { message: `${id} keeps changing height` }).toBe(true);
};
interface Panel { ribbon: string; pad: string; title: string; height: number }
const snapshot = (page: Page) => page.evaluate((): Panel => {
  const panel = document.getElementById('cardwrap')!;
  return { ribbon: getComputedStyle(panel.querySelector('.ptitle')!).display, pad: getComputedStyle(panel).paddingTop, title: document.getElementById('m-title')!.textContent ?? '', height: panel.offsetHeight };
});
/** Records the panel in the frame its close starts in (after every microtask of the change, before the first paint). */
const watch = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __closed: unknown[] };
  w.__closed = [];
  const panel = document.getElementById('cardwrap')!;
  new MutationObserver(records => {
    // A close that starts and ends in one task (no animation) leaves the class off again; the old values still show it happened.
    const hadMark = (r: MutationRecord): boolean => (r.oldValue ?? '').includes('is-closing');
    if (!panel.classList.contains('is-closing') && !(records.some(hadMark) && records.some(r => !hadMark(r)))) return;
    const quick = !panel.classList.contains('is-closing');
    requestAnimationFrame(() => w.__closed.push({ quick,
      ribbon: getComputedStyle(panel.querySelector('.ptitle')!).display, pad: getComputedStyle(panel).paddingTop, title: document.getElementById('m-title')!.textContent ?? '', height: panel.offsetHeight,
      inert: panel.inert, open: document.querySelectorAll('.cv:not([hidden])').length,
    }));
  }).observe(panel, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
});
const closed = (page: Page) => page.evaluate(() => (window as unknown as { __closed: (Panel & { inert: boolean; open: number; quick: boolean })[] }).__closed);

interface Card { id: string; open: (page: Page) => Promise<void>; boot?: (page: Page) => Promise<void>; x?: string; preset?: Record<string, string>; outside?: boolean; home?: string }
const byHash = (hash: string) => (page: Page) => page.evaluate(h => { location.hash = h; }, hash);
const byClick = (selector: string) => (page: Page) => page.evaluate(s => document.querySelector<HTMLElement>(s)!.click(), selector);
const CARDS: Card[] = [
  { id: 'm-settings', open: byHash('#/settings'), x: 'm-settings-back', outside: true },
  { id: 'm-profile', open: byHash('#/profile'), x: 'pf-back', outside: true },
  { id: 'm-stats', open: byHash('#/profile/stats'), x: 'st-back', outside: true },
  { id: 'm-quests-screen', open: byClick('#m-quests'), x: 'quest-close', outside: true },
  { id: 'm-shop', open: byClick('#m-shop1'), x: 'shop-back', outside: true },
  { id: 'm-credits', open: byHash('#/credits'), x: 'm-credits-back', outside: true },
  { id: 'm-replays', open: byHash('#/replays'), x: 'm-replays-back', outside: true },
  { id: 'm-news', open: byClick('#m-news-icon'), x: 'm-news-back', outside: true },
  { id: 'm-admin', open: byHash('#/admin'), x: 'admin-back', outside: true, boot: bootAdmin },
  { id: 'm-notfound', open: byHash('#/zzz'), x: 'm-notfound-back', outside: true },
];
const PATHS = ['x', 'escape', 'outside', 'browser-back'] as const;

for (const card of CARDS) {
  for (const path of PATHS) {
    if ((path === 'outside' && !card.outside) || (path === 'browser-back' && ['m-quests-screen', 'm-shop'].includes(card.id))) continue;   // no history entry / no outside tap
    test(`${card.id} closes on the panel by ${path} @desktop @mobile`, async ({ page }) => {
      await (card.boot ?? boot)(page);
      await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
      await card.open(page);
      await settle(page, card.id);
      const before = await snapshot(page);
      await watch(page);
      if (path === 'x') await page.evaluate(id => document.getElementById(id)!.click(), card.x!);
      else if (path === 'escape') await page.keyboard.press('Escape');
      else if (path === 'outside') await page.mouse.click(4, 4);
      else await page.goBack();
      await expect.poll(async () => (await closed(page)).length, { timeout: 3000, message: `${card.id} via ${path} plays no close` }).toBeGreaterThan(0);
      const during = (await closed(page))[0]!;
      console.log(`EXIT ${card.id} via ${path}: closes; ribbon ${before.ribbon}->${during.ribbon}, padding ${before.pad}->${during.pad}, title "${before.title}"->"${during.title}"`);
      if (card.id === 'm-profile') expect(before.ribbon, 'with progression on the profile card has no ribbon').toBe('none');
      if (card.id === 'm-stats') expect(during.title, 'Stats keeps its title').toBe('Stats');
      expect(during.ribbon, 'ribbon').toBe(before.ribbon);
      expect(during.pad, 'padding-top').toBe(before.pad);
      expect(during.title, 'title').toBe(before.title);
      expect(Math.abs(during.height - before.height), `box height ${before.height} -> ${during.height}`).toBeLessThan(1.5);
      expect(during.quick, 'the close runs an animation').toBe(false);
      expect(during.inert).toBe(true);
      expect(during.open).toBe(0);
    });
  }
}

test('a link from one card to another keeps the panel open @desktop @mobile', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => { location.hash = '#/profile'; });
  await settle(page, 'm-profile');
  await watch(page);
  // Real clicks: WebKit skips history entries made without a user gesture, so a scripted click can make Back a no-op there.
  await page.locator('#pf-stats-open').click();
  await settle(page, 'm-stats');
  // Positive signal after the change: the panel is open, not closing, and shows the new card.
  const linked = await page.evaluate(() => ({ closing: document.getElementById('cardwrap')!.classList.contains('is-closing'), open: [...document.querySelectorAll('.cv:not([hidden])')].map(card => card.id) }));
  expect(linked.closing, 'card to card does not mark the panel closing').toBe(false);
  expect(linked.open).toEqual(['m-stats']);
  expect(await closed(page), 'the watcher recorded no close').toEqual([]);
  console.log('EXIT m-profile via link to m-stats: panel stays open, no close');
  // Control, same setup: the watcher does record a real close when the cards give way to the home screen.
  await page.locator('#st-back').click();
  await settle(page, 'm-profile');
  expect(await closed(page), 'stats back to profile is card to card as well').toEqual([]);
  await page.locator('#pf-back').click();
  await expect.poll(async () => (await closed(page)).length, { timeout: 8000, message: 'the watcher sees a real close' }).toBe(1);
});

test('onboarding closes on the panel when the profile is made @desktop @mobile', async ({ page }) => {
  await boot(page, {});
  await settle(page, 'm-onboard');
  await page.evaluate(() => document.getElementById('ob-new')!.click());
  await page.locator('#ob-name').fill('Anna');
  await watch(page);
  await page.evaluate(() => document.getElementById('ob-go')!.click());
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', true);
  await expect.poll(async () => (await closed(page)).length, { timeout: 3000, message: 'onboarding plays no close' }).toBeGreaterThan(0);
  const during = (await closed(page))[0]!;
  expect(during.inert).toBe(true);
  expect(during.open).toBe(0);
  console.log('EXIT m-onboard via make profile: closes (the form view gives way to the start view as it fades)');
});
