import { expect, test, type Page } from '../support/test';
import { boot, bootAdmin, settle } from './panel-boot';
import { BOOT_TIMEOUT_MS, expectBooted } from './wait-for-state';

// #1116: every card closes on the real panel (`.cardwrap.is-closing`), by every way out, with the ribbon and padding the player last saw.
// Animations are ON. The result of each walk is printed as `EXIT card via path: ...` for the PR body.
// Runs in all four projects (chromium and webkit, desktop and mobile): Back goes through the history, which differs per engine.
test.use({ locale: 'en-US' });

interface Panel { ribbon: string; pad: string; title: string; height: number }
const snapshot = (page: Page) => page.evaluate((): Panel => {
  const panel = document.getElementById('cardwrap')!;
  return { ribbon: getComputedStyle(panel.querySelector('.ptitle')!).display, pad: getComputedStyle(panel).paddingTop, title: document.getElementById('m-title')!.textContent ?? '', height: panel.offsetHeight };
});
/**
 * Records the panel at the start of its close: after every microtask of the change, before any later task or frame. Not in a frame: the
 * fixed clock of the boot makes `requestAnimationFrame` a timer, which on a busy machine can run after the 200 ms close has already ended.
 */
const watch = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __closed: unknown[] };
  w.__closed = [];
  const panel = document.getElementById('cardwrap')!;
  new MutationObserver(records => {
    // A close that starts and ends in one task (no animation) leaves the class off again; the old values still show it happened.
    const hadMark = (r: MutationRecord): boolean => (r.oldValue ?? '').includes('is-closing');
    if (!panel.classList.contains('is-closing') && !(records.some(hadMark) && records.some(r => !hadMark(r)))) return;
    const quick = !panel.classList.contains('is-closing');
    // Queued behind the other observers of this change (the one that keeps the ribbon title), so their work is in the reading.
    queueMicrotask(() => w.__closed.push({ quick,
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
  { id: 'm-newprofile', open: byHash('#/profile/new'), x: 'np-back', outside: true },
  { id: 'm-me', open: byHash('#/me'), x: 'me-back', outside: true },
  { id: 'm-quests-screen', open: byClick('#m-quests'), x: 'quest-close', outside: true },
  { id: 'm-credits', open: byHash('#/credits'), x: 'm-credits-back', outside: true },
  { id: 'm-feedback', open: byHash('#/feedback'), x: 'm-feedback-back', outside: true },
  { id: 'm-replays', open: byHash('#/replays'), x: 'm-replays-back', outside: true },
  { id: 'm-news', open: byClick('#m-news-icon'), x: 'm-news-back', outside: true },
  { id: 'm-admin', open: byHash('#/admin'), x: 'admin-back', outside: true, boot: bootAdmin },
  { id: 'm-notfound', open: byHash('#/zzz'), x: 'm-notfound-back', outside: true },
];
const PATHS = ['x', 'escape', 'outside', 'browser-back'] as const;

for (const card of CARDS) {
  for (const path of PATHS) {
    if ((path === 'outside' && !card.outside) || (path === 'browser-back' && card.id === 'm-quests-screen')) continue;   // no history entry / no outside tap
    test(`${card.id} closes on the panel by ${path} @desktop @mobile`, async ({ page }) => {
      await (card.boot ?? boot)(page);
      await expectBooted(page);
      await card.open(page);
      await settle(page, card.id);
      const before = await snapshot(page);
      await watch(page);
      if (path === 'x') await page.evaluate(id => document.getElementById(id)!.click(), card.x!);
      else if (path === 'escape') await page.keyboard.press('Escape');
      else if (path === 'outside') await page.mouse.click(4, 4);
      else await page.goBack();
      await expect.poll(async () => (await closed(page)).length, { timeout: BOOT_TIMEOUT_MS, message: `${card.id} via ${path} plays no close` }).toBeGreaterThan(0);
      const during = (await closed(page))[0]!;
      console.log(`EXIT ${card.id} via ${path}: closes; ribbon ${before.ribbon}->${during.ribbon}, padding ${before.pad}->${during.pad}, title "${before.title}"->"${during.title}"`);
      if (card.id === 'm-profile') expect(during.title, 'the editor keeps its title').toBe('Edit profile');
      if (card.id === 'm-quests-screen') expect(during.title, 'Goals keeps its title').toBe('Goals');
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
  await page.evaluate(() => { location.hash = '#/profile/stats'; });
  await settle(page, 'm-me');   // the former address of the statistics (#3076)
  // Positive signal after the change: the panel is open, not closing, and shows the new card.
  const linked = await page.evaluate(() => ({ closing: document.getElementById('cardwrap')!.classList.contains('is-closing'), open: [...document.querySelectorAll('.cv:not([hidden])')].map(card => card.id) }));
  expect(linked.closing, 'card to card does not mark the panel closing').toBe(false);
  expect(linked.open).toEqual(['m-me']);
  expect(await closed(page), 'the watcher recorded no close').toEqual([]);
  console.log('EXIT m-profile via link to m-me: panel stays open, no close');
  // Control, same setup: the watcher does record a real close when the cards give way to the home screen.
  await page.locator('#me-back').click();
  await expect.poll(async () => (await closed(page)).length, { timeout: BOOT_TIMEOUT_MS, message: 'the watcher sees a real close' }).toBe(1);
});

test('onboarding closes on the panel when the profile is made @desktop @mobile', async ({ page }) => {
  await boot(page, {});
  await settle(page, 'm-onboard');
  await page.evaluate(() => document.getElementById('ob-new')!.click());
  await page.locator('#ob-name').fill('Anna');
  await watch(page);
  await page.evaluate(() => document.getElementById('ob-go')!.click());
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', true);
  await expect.poll(async () => (await closed(page)).length, { timeout: BOOT_TIMEOUT_MS, message: 'onboarding plays no close' }).toBeGreaterThan(0);
  const during = (await closed(page))[0]!;
  expect(during.inert).toBe(true);
  expect(during.open).toBe(0);
  console.log('EXIT m-onboard via make profile: closes (the form view gives way to the start view as it fades)');
});
