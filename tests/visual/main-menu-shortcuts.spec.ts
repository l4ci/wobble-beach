import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { pickLang } from './settings-lang';
import { expectBooted } from './wait-for-state';

const BUILD = '/dist/index.html';
const shown = (page: Page, selector: string) => expect(page.locator(selector)).toHaveJSProperty('hidden', false);

test.use({ locale: 'de-DE' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(preset => {
    if (localStorage.getItem('bv.identities')) return; // retain purchases and settings on reload
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.playerGold);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(BUILD);
  await page.locator('#boot-loading').waitFor({ state: 'detached' });
  await expectBooted(page);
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

    test('each quick play button carries one decorative mode icon and keeps its label as the name @desktop @mobile', async ({ page }) => {
      // 2p and tournament left the home with the Lobby layout (#1126); they stay reachable through Spielen.
      for (const mode of ['bot', 'online']) {
        const button = page.locator(`#m-step1 [data-quick="${mode}"]`);
        await expect(button.locator('svg.mode-icon')).toHaveCount(1);
        await expect(button.locator('svg.mode-icon')).toHaveAttribute('aria-hidden', 'true');
        expect((await button.innerText()).trim()).not.toBe('');
      }
    });

    test('Umkleide sits in the bottom bar left of Spielen, 44px high, clear of the other entries @desktop @mobile', async ({ page }) => {
      const link = page.locator('#m-inv1');
      await expect(link).toBeVisible();
      await expect(page.locator('#m-step1 nav.home-nav #m-inv1')).toHaveCount(1);
      const [l, p, s] = await Promise.all(['#m-inv1', '#m-playbig', '#m-shop1'].map(q => page.locator(q).boundingBox()));
      expect(l!.x + l!.width).toBeLessThanOrEqual(p!.x);   // left of the raised Spielen button
      expect(l!.height).toBeGreaterThanOrEqual(44);
      expect(l!.height).toBeLessThan(p!.height);
      expect(l!.x + l!.width).toBeLessThanOrEqual(s!.x + 1);   // Umkleide, then Shop
      await expect(page.locator('#m-step1 .dock, #m-step1 .stack, #m-wardrobe')).toHaveCount(0);
      await link.click();
      await shown(page, '#inv-back');
    });

    test('online shortcut opens the same lobby by click, tap and keyboard @desktop @mobile', async ({ page, browserName }, info) => {
      const online = page.locator('#m-step1 [data-quick="online"]');
      await expect(online).not.toHaveClass(/dim/);
      await expect(online).toHaveText('Online');
      await online.click();
      await shown(page, '#m-online');
      await expect(page.locator('#ol-speed .chip')).toHaveCount(2);
      const lobby = await page.locator('#m-online').innerText();
      await page.click('#ol-back');
      await shown(page, '#m-step1');
      await page.click('#m-playbig');
      await page.click('.modebtn[data-mode="online"]');
      await shown(page, '#m-online');
      expect(await page.locator('#m-online').innerText()).toBe(lobby);
      await page.click('#ol-back');
      await page.click('#m-sub-back');

      // Reach the shortcut through native sequential keyboard navigation: Online follows the event chip, or Bot when the chip is hidden.
      await page.locator(await page.locator('#m-event').isVisible() ? '#m-event' : '[data-quick="bot"]').focus();
      // WebKit on macOS uses Option+Tab to include buttons in sequential navigation.
      await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
      await expect(online).toBeFocused();
      await page.keyboard.press('Enter');
      await shown(page, '#m-online');
      expect(await page.locator('#m-online').innerText()).toBe(lobby);

      if (info.project.use.hasTouch) {
        await page.click('#ol-back');
        await shown(page, '#m-step1');
        await online.tap();
        await shown(page, '#m-online');
        expect(await page.locator('#m-online').innerText()).toBe(lobby);
      }
    });
  });
}

test('bottom bar follows profile and Purist through settings and menu returns; inventory buys and equips @desktop @mobile', async ({ page, browserName }) => {
  const shop = page.locator('#m-shop1');
  await expect(shop).toBeVisible();
  // Tab order is DOM order: Umkleide, Shop, Spielen, (Quests), Erfolge. Replays moved to the top rail, before them.
  const chain = ['#m-shop1', '#m-playbig', ...(await page.locator('#m-quests').isVisible() ? ['#m-quests'] : []), '#m-ach1'];
  await page.locator('#m-inv1').focus();
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  for (const next of chain) {
    await page.keyboard.press(tab);
    await expect(page.locator(next)).toBeFocused();
  }
  // Arrows move spatially along the bar: Umkleide -> Shop -> Spielen.
  await page.locator('#m-inv1').focus();
  await page.keyboard.press('ArrowRight');
  await expect(shop).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#m-playbig')).toBeFocused();

  await page.click('#settings-button');
  await page.locator('#c-purist .swt').click();
  await page.click('#m-settings-back');
  await expect(shop).toBeHidden();
  await expect(page.locator('#m-inv1')).toBeHidden();
  await expect(page.locator('#m-replays1')).toBeHidden();
  await expect(page.locator('#m-ach1')).toBeHidden();
  await expect(page.locator('#m-playbig')).toBeVisible();   // Spielen stays when the entries around it go
  await page.click('#settings-button');
  await page.locator('#c-purist .swt').click();
  await pickLang(page, 'English');
  await page.click('#m-settings-back');
  await expect(shop).toBeVisible();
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
  await expect(shop).toBeVisible();
  await page.reload();
  await expectBooted(page);
  await expect(shop).toBeVisible();
  await page.click('#m-inv1');
  await page.click('[data-chip="head-top"]');
  await expect(cap.locator('..')).toHaveClass(/on/);
  await expect(page.locator('#inv-gold')).toHaveText('70');
});

test('Bot quick shortcut still opens its setup screen @desktop @mobile', async ({ page }) => {
  // The 2p and tournament quick buttons left the home (#1126); Spielen -> play screen reaches both.
  await expect(page.locator('[data-quick="2p"], [data-quick="tournament"]')).toHaveCount(0);
  await page.locator('[data-quick="bot"]').click();
  await shown(page, '#m-step2');
  await page.click('#m-back');
  await shown(page, '#m-step1');
});

test('2-player and tournament stay reachable through Spielen @desktop @mobile', async ({ page }, info) => {
  await page.click('#m-playbig');
  await shown(page, '#m-sub');
  await page.locator('.modebtn[data-mode="tournament"]').click();
  await shown(page, '#m-tour');
  await page.click('#t-back');
  await shown(page, '#m-sub');
  if (!info.project.use.hasTouch) {
    await page.locator('.modebtn[data-mode="2p"]').click();
    await shown(page, '#m-step2');
    await expect(page.locator('#m-slots')).toBeVisible();
  }
});


test('history chips route through the mode action and only actual starts persist history @desktop @mobile', async ({ page }) => {
  await page.evaluate(() => {
    const st = JSON.parse(localStorage.getItem('bv.settings')!);
    Object.assign(st, { lastPlayedMode: 'tournament', playCounts: { tournament: 3, bots: 7, bot: 1, online: 2, '2p': 0, event: 0 } });
    localStorage.setItem('bv.settings', JSON.stringify(st));
  });
  await page.reload(); await expectBooted(page);
  await expect(page.locator('.home-quick [data-quick]')).toHaveCount(2);
  await expect(page.locator('.home-quick [data-quick="tournament"]')).toBeVisible();
  await page.locator('[data-quick="bots"]').click();
  await shown(page, '#m-step2');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).playCounts.bots)).toBe(7);
  await page.locator('#m-play').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).playCounts.bots)).toBe(8);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).lastPlayedMode)).toBe('bots');
  await page.goto(BUILD); await expectBooted(page);
  await expect(page.locator('.home-quick [data-quick]')).toHaveCount(2);
  await expect(page.locator('[data-quick="bots"]')).toBeVisible();
  await expect(page.locator('[data-quick="tournament"]')).toBeVisible();
  await page.locator('#m-event').click();
  await shown(page, '#m-sub');
  await expect(page.locator('#weekly-event-details')).toBeVisible();
});
