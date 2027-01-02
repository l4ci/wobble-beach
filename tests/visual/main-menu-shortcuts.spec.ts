import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';
import { pickLang } from './settings-lang';
import { allowLocalModes, settleHome } from './menu-entry';

const BUILD = '/dist/index.html';
const shown = (page: Page, selector: string) => expect(page.locator(selector)).toHaveJSProperty('hidden', false);

/** Loads the home again with `mode` as the last played one. */
async function lastMode(page: Page, mode: string, more: { devs?: [string, string] } = {}): Promise<void> {
  await page.evaluate(({ mode, more }) => {
    const st = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...st, ...more, lastPlayedMode: mode, playCounts: { ...st.playCounts, [mode]: 1 } }));
  }, { mode, more });
  await page.reload(); await settleHome(page);
}

test.use({ locale: 'de-DE' });

test.beforeEach(async ({ page }) => {
  await seedPage(page, { preset: PRESETS.playerSignpost, missing: 'bv.identities' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(BUILD);
  await page.locator('#boot-loading').waitFor({ state: 'detached' });
  await settleHome(page);
});

for (const locale of ['de-DE', 'en-US'] as const) {
  test.describe(locale, () => {
    test.use({ locale });
    test('title and credits omit the version; footer keeps VERSION @desktop @mobile', async ({ page }) => {
      await expect(page.locator('#m-brand .logo')).toHaveAttribute('aria-label', 'Wobble Beach');
      await expect(page.locator('#version')).toHaveText(`v${readFileSync('VERSION', 'utf8').trim()}`);
      await page.click('#settings-button'); await page.click('#settings-credits');   // the credits live in the settings (#1233)
      await shown(page, '#m-credits');
      await expect(page.locator('#m-credits .big')).toHaveText('Wobble Beach');
    });

    test('PLAY has no icon; Again has one decorative icon and names the last mode @desktop @mobile', async ({ page }) => {
      await expect(page.locator('#m-playbig svg')).toHaveCount(0);
      await expect(page.locator('#m-again')).toBeHidden();   // no match played yet
      await lastMode(page, 'bot');
      await expect(page.locator('#m-again svg[aria-hidden="true"]')).toHaveCount(1);
      await expect(page.locator('#m-again')).toHaveText(locale === 'de-DE' ? 'Nochmal: Gegen Bot' : 'Again: Vs Bot');
    });

    test('Umkleide sits in the bottom bar left of Spielen, 44px high, clear of the other entries @desktop @mobile', async ({ page }) => {
      const link = page.locator('#m-inv1');
      await expect(link).toBeVisible();
      await expect(page.locator('#m-step1 nav.home-nav #m-inv1')).toHaveCount(1);
      const [l, p, s] = await Promise.all(['#m-inv1', '#m-playbig', '#m-quests'].map(q => page.locator(q).boundingBox()));
      expect(l!.x + l!.width).toBeLessThanOrEqual(p!.x);   // left of the raised Spielen button
      expect(l!.height).toBeGreaterThanOrEqual(44);
      expect(l!.height).toBeLessThanOrEqual(p!.height);
      expect(p!.x + p!.width).toBeLessThanOrEqual(s!.x + 1);   // Quests sits to the right of Play
      await expect(page.locator('#m-step1 .dock, #m-step1 .stack, #m-wardrobe')).toHaveCount(0);
      await link.click();
      await shown(page, '#inv-back');
    });

    test('Again: Online opens the Online tab while offline by click, tap and keyboard; no search starts @desktop @mobile', async ({ page, browserName }, info) => {
      await lastMode(page, 'online');
      await page.context().setOffline(true);
      const again = page.locator('#m-again');
      const onQuick = async () => {
        await shown(page, '#m-sub');
        await expect(page.locator('#oc-retry')).toBeFocused();
        await expect(page.locator('#m-online-status')).toBeHidden();
        await page.click('#m-sub-back');
        await shown(page, '#m-step1');
      };
      await again.click();
      await onQuick();
      // Again follows the event button in the native Tab order; on a desktop, the last board of the signpost (#3083) and then the figure (#3262).
      await page.locator('#m-event:visible, #m-sign-quests:visible').focus();
      if (await page.locator('#m-sign-quests').isVisible()) {
        await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
        await expect(page.locator('#m-figure')).toBeFocused();
      }
      // WebKit on macOS uses Option+Tab to include buttons in sequential navigation.
      await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
      await expect(again).toBeFocused();
      await page.keyboard.press('Enter');
      await onQuick();
      if (info.project.use.hasTouch) { await again.tap(); await onQuick(); }
    });

    test('Again: Online starts the search in one tap; closing it leads back to Again @desktop @mobile', async ({ page }) => {
      await lastMode(page, 'online');
      await page.locator('#m-again').click();
      await shown(page, '#m-online-status');
      await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', true);
      // The browser takes the focus off the hidden button some ms later. An Escape before that looks like no change to the delayed refocus (keyboard-nav.ts).
      await expect(page.locator('#m-again')).not.toBeFocused();
      await page.keyboard.press('Escape');
      await shown(page, '#m-step1');
      await expect(page.locator('#m-again')).toBeFocused();
    });
  });
}

test('bottom bar follows profile and Purist through settings and menu returns; inventory buys and equips @desktop @mobile', async ({ page, browserName }) => {
  await expect(page.locator('#m-shop1')).toHaveCount(0);
  // Tab order is DOM order: Umkleide, Spielen, Ziele. Watch moved to the top rail, before them.
  const chain = ['#m-playbig', '#m-quests'];
  await page.locator('#m-inv1').focus();
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  for (const next of chain) {
    await page.keyboard.press(tab);
    await expect(page.locator(next)).toBeFocused();
  }
  // Arrows move spatially along the bar: Umkleide -> Spielen.
  await page.locator('#m-inv1').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#m-playbig')).toBeFocused();

  await page.click('#settings-button');
  await page.locator('#c-purist .swt').click();
  await page.click('#m-settings-back');
  await expect(page.locator('#m-inv1')).toBeHidden();
  await expect(page.locator('#m-replays1')).toBeHidden();
  await expect(page.locator('#m-quests')).toBeHidden();
  await expect(page.locator('#m-playbig')).toBeVisible();   // Spielen stays when the entries around it go
  await page.click('#settings-button');
  await page.locator('#c-purist .swt').click();
  await pickLang(page, 'English');
  await page.click('#m-settings-back');
  await expect(page.locator('#m-inv1')).toBeVisible();
  await expect(page.locator('#m-replays1')).toBeVisible();

  await page.click('#m-inv1');
  await shown(page, '#m-inventory');
  await expect(page.locator('#inv-gold')).toHaveText('130');
  await page.click('[data-chip="head-top"]');
  const cap = page.locator('.inv-main[data-part="cap"]');
  await cap.click();
  await expect(page.locator('#inv-buybar')).toBeVisible();
  await expect(cap.locator('..')).toHaveClass(/on/); // preview
  await expect(page.locator('#inv-gold')).toHaveText('130');
  await page.click('#inv-no');
  await expect(cap.locator('..')).not.toHaveClass(/on/);
  await cap.click();
  await page.click('#inv-buy');
  // The variant bar stays open after the purchase and its action row now reads Owned (#671).
  await expect(page.locator('#inv-buy')).toBeDisabled();
  await expect(page.locator('#inv-no')).toBeHidden();
  await expect(page.locator('#inv-gold')).toHaveText('70');
  await expect(cap.locator('..')).toHaveClass(/on/);
  await expect(cap.locator('..')).not.toHaveClass(/locked/);
  await cap.click(); // unequip
  await expect(cap.locator('..')).not.toHaveClass(/on/);
  await cap.click(); // equip owned item
  await page.click('#inv-buy'); // selecting only previews; Equip wears it (#1237)
  await expect(cap.locator('..')).toHaveClass(/on/);
  await page.click('#inv-back');
  await shown(page, '#m-step1');
  await page.reload();
  await settleHome(page);
  await page.click('#m-inv1');
  await page.click('[data-chip="head-top"]');
  await expect(cap.locator('..')).toHaveClass(/on/);
  await expect(page.locator('#inv-gold')).toHaveText('70');
});

test('2-player and tournament stay reachable through Spielen @desktop @mobile', async ({ page }, info) => {
  await page.click('#m-playbig');
  await shown(page, '#m-sub');
  // A phone without a second input device shows the message in their place (#3329); with one they are reachable as everywhere.
  if (info.project.use.hasTouch) {
    await page.click('#play-tab-two');
    await expect(page.locator('#play-two-empty')).toBeVisible();
    for (const mode of ['2p', 'tournament']) await expect(page.locator(`.modebtn[data-mode="${mode}"]`)).toBeHidden();
    await page.click('#m-sub-back');
    await allowLocalModes(page);
    await page.click('#m-playbig');
    await shown(page, '#m-sub');
  }
  await clickTile(page, '.modebtn[data-mode="tournament"]');
  await shown(page, '#m-tour');
  await page.click('#t-back');
  await shown(page, '#m-sub');
  await clickTile(page, '.modebtn[data-mode="2p"]');
  await shown(page, '#m-step2');
  await expect(page.locator('#m-slots')).toBeVisible();
});

test('Again starts the last mode in one tap and counts the match; a tournament opens its setup @desktop @mobile', async ({ page }, info) => {
  await lastMode(page, 'bots');
  await page.locator('#m-again').click();
  await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).playCounts.bots)).toBe(2);
  await page.evaluate(() => localStorage.removeItem('bv.openMatch.v1'));
  await page.goto(BUILD); await settleHome(page);
  await lastMode(page, 'tournament');
  // A phone without a gamepad or keyboard cannot play it, so Again is not offered (#3164).
  if (info.project.use.hasTouch) await expect(page.locator('#m-again')).toBeHidden();
  else {
    await page.locator('#m-again').click();
    await shown(page, '#m-tour');
    await page.click('#t-back');
    await page.goto(BUILD); await settleHome(page);
  }
  await page.locator('#m-event:visible, #m-sign-event:visible').click();
  await shown(page, '#m-step1');
  await expect(page.locator('#weekly-event-details')).toBeVisible();
});

declare global { interface Window { againPads: number } }
/** Connected controllers at rest, `count` of them after every load. */
async function fakePads(page: Page, count: number): Promise<void> {
  await page.addInitScript(count => {
    window.againPads = count;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => Array.from({ length: window.againPads }, (_, index) => ({
      index, connected: true, id: `Again pad ${index}`, mapping: 'standard', timestamp: 0, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    })) });
  }, count);
}

test('Again: 1v1 starts the match in one tap; with two controllers and no sides yet it opens the setup, which names the conflict @desktop', async ({ page }) => {
  await lastMode(page, '2p', { devs: ['wasd', 'arrows'] });
  await page.locator('#m-again').click();
  await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).playCounts['2p'])).toBe(2);
  await page.evaluate(() => localStorage.removeItem('bv.openMatch.v1'));
  await page.goto(BUILD); await settleHome(page);
  await fakePads(page, 2);
  await lastMode(page, '2p', { devs: ['gamepad', 'gamepad'] });
  await page.evaluate(() => localStorage.removeItem('bv.openMatch.v1'));
  await page.reload(); await settleHome(page);
  await page.locator('#m-again').click();
  await shown(page, '#m-step2');
  await expect(page.locator('#m-input-conflict')).toBeVisible();
  await expect(page.locator('#m-play')).toBeDisabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).playCounts['2p']), 'no match started').toBe(1);
});

test('Again: 1v1 on a phone comes and goes with a controller, and a refused tap says why @mobile', async ({ page }) => {
  await fakePads(page, 0);
  const pads = (n: number, event?: string) => page.evaluate(({ n, event }) => { window.againPads = n; if (event) dispatchEvent(new Event(event)); }, { n, event });
  await lastMode(page, '2p');
  const again = page.locator('#m-again');
  await expect(again).toBeHidden();
  await pads(1, 'gamepadconnected');
  await expect(again).toHaveText('Nochmal: 1 gegen 1');
  await pads(0);   // the controller is gone, the browser has not told yet
  await again.tap();
  await expect(page.locator('#toast')).toContainText('Zu zweit braucht es ein Tablet');
  await shown(page, '#m-step1');
  await again.focus();
  await pads(0, 'gamepaddisconnected');
  await expect(again).toBeHidden();
  await expect(page.locator('#m-playbig')).toBeFocused();
});

test('Tab follows the look of the icons: News first on an upright phone, last in the row @desktop', async ({ page }) => {
  const order = () => page.evaluate(() => {
    const icons = [...document.querySelectorAll<HTMLElement>('.home-rail > button:not([hidden])')], at = (b: HTMLElement) => { const r = b.getBoundingClientRect(); return r.y * 10_000 + r.x; };
    return { dom: icons.map(b => b.id), look: [...icons].sort((a, b) => at(a) - at(b)).map(b => b.id) };
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(order).toEqual({ dom: ['m-replays1', 'm-news-icon'], look: ['m-replays1', 'm-news-icon'] });
  await page.locator('#m-news-icon').focus();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(order).toEqual({ dom: ['m-news-icon', 'm-replays1'], look: ['m-news-icon', 'm-replays1'] });
  await expect(page.locator('#m-news-icon'), 'the turn keeps the focus').toBeFocused();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(order).toEqual({ dom: ['m-replays1', 'm-news-icon'], look: ['m-replays1', 'm-news-icon'] });
});
