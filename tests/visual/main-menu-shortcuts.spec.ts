import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { pickLang } from './settings-lang';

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
  await shown(page, '#m-step1');
});

for (const locale of ['de-DE', 'en-US'] as const) {
  test.describe(locale, () => {
    test.use({ locale });
    test('title and credits omit the version; footer keeps VERSION @desktop @mobile', async ({ page }) => {
      await expect(page.locator('#m-brand .logo')).toHaveAttribute('aria-label', 'Wobble Beach');
      await expect(page.locator('#version')).toHaveText(`v${readFileSync('VERSION', 'utf8').trim()}`);
      await page.click('#m-credits1');
      await shown(page, '#m-credits');
      await expect(page.locator('#m-credits .big')).toHaveText('Wobble Beach');
    });

    test('each quick play button carries one decorative mode icon and keeps its label as the name @desktop @mobile', async ({ page }) => {
      for (const mode of ['bot', '2p', 'tournament', 'online']) {
        const button = page.locator(`#m-step1 [data-quick="${mode}"]`);
        await expect(button.locator('svg.mode-icon')).toHaveCount(1);
        await expect(button.locator('svg.mode-icon')).toHaveAttribute('aria-hidden', 'true');
        expect((await button.innerText()).trim()).not.toBe('');
      }
    });

    test('wardrobe is a play-style text link below PLAY, clear of the dock @desktop @mobile', async ({ page }) => {
      const link = page.locator('#m-wardrobe');
      await expect(link).toBeVisible();
      await expect(page.locator('#m-step1 .sub #m-wardrobe')).toHaveCount(0);   // no longer a chip in a quick-mode row
      const [l, p, d, c] = await Promise.all(['#m-wardrobe', '#m-playbig', '#m-step1 .dock', '#m-credits1'].map(s => page.locator(s).boundingBox()));
      expect(l!.y).toBeGreaterThan(p!.y + p!.height - 1);
      expect(l!.height).toBeLessThan(p!.height);
      for (const other of [d!, c!]) {
        const apart = l!.x + l!.width <= other.x || other.x + other.width <= l!.x || l!.y + l!.height <= other.y || other.y + other.height <= l!.y;
        expect(apart).toBe(true);
      }
      await link.click();
      await shown(page, '#inv-back');
    });

    test('online shortcut opens the same lobby by click, tap and keyboard @desktop @mobile', async ({ page, browserName }, info) => {
      const online = page.locator('#m-step1 [data-i18n="menu.main.online"]').locator('..');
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

      // Reach the shortcut through native sequential keyboard navigation.
      await page.locator('[data-quick="tournament"]').focus();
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

test('shop dock follows profile and Purist through settings and menu returns; inventory buys and equips @desktop @mobile', async ({ page, browserName }) => {
  const shop = page.locator('#m-shop1');
  await expect(shop).toBeVisible();
  await page.locator('#m-inv1').focus();
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await page.keyboard.press(tab);
  await expect(shop).toBeFocused();
  await page.keyboard.press(tab);
  await expect(page.locator('#m-replays1')).toBeFocused();
  await page.keyboard.press(tab);
  await expect(page.locator('#m-ach1')).toBeFocused();
  await page.locator('#m-inv1').focus();
  await page.keyboard.press('ArrowRight');
  await expect(shop).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#m-replays1')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#m-ach1')).toBeFocused();

  await page.click('#settings-button');
  await page.locator('#c-purist .swt').click();
  await page.click('#m-settings-back');
  await expect(shop).toBeHidden();
  await expect(page.locator('#m-inv1')).toBeHidden();
  await expect(page.locator('#m-replays1')).toBeHidden();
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
  await expect(page.locator('#inv-gold')).toHaveText('5');
  await expect(cap.locator('..')).toHaveClass(/on/);
  await expect(cap.locator('..')).not.toHaveClass(/locked/);
  await cap.click(); // unequip
  await expect(cap.locator('..')).not.toHaveClass(/on/);
  await cap.click(); // equip owned item
  await expect(cap.locator('..')).toHaveClass(/on/);
  await page.click('#inv-back');
  await shown(page, '#m-step1');
  await expect(shop).toBeVisible();
  await page.reload();
  await shown(page, '#m-step1');
  await expect(shop).toBeVisible();
  await page.click('#m-inv1');
  await page.click('[data-chip="head-top"]');
  await expect(cap.locator('..')).toHaveClass(/on/);
  await expect(page.locator('#inv-gold')).toHaveText('5');
});

test('other quick shortcuts still open their setup screens @desktop @mobile', async ({ page }, info) => {
  await page.locator('[data-quick="bot"]').click();
  await shown(page, '#m-step2');
  await page.click('#m-back');
  await shown(page, '#m-step1');
  await page.locator('[data-quick="tournament"]').click();
  await shown(page, '#m-tour');
  await page.click('#t-back');
  await shown(page, '#m-step1');
  const twoPlayer = page.locator('[data-quick="2p"]');
  if (info.project.use.hasTouch) {
    await expect(twoPlayer).toBeHidden(); // locked on phones: no quick button (#547); the play screen keeps the locked card
  } else {
    await twoPlayer.click();
    await shown(page, '#m-step2');
    await expect(page.locator('#m-slots')).toBeVisible();
  }
});
