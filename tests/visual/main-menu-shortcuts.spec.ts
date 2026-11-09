import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';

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
      await expect(page.locator('#m-credits1')).toHaveCount(0);   // the home link is gone; credits live in Settings, About
      await page.click('#settings-button');
      await shown(page, '#m-settings');
      await page.click('#set-tab-about');
      await expect(page.locator('#set-about .big')).toHaveText('Wobble Beach');
    });

    test('wardrobe is a play-style text link below PLAY, clear of the dock @desktop @mobile', async ({ page }) => {
      const link = page.locator('#m-wardrobe'), play = page.locator('#m-playbig');
      await expect(link).toBeVisible();
      await expect(page.locator('#m-step1 .sub #m-wardrobe')).toHaveCount(0);   // no longer a chip in a quick-mode row
      const [l, p, d] = await Promise.all(['#m-wardrobe', '#m-playbig', '#m-step1 .dock'].map(s => page.locator(s).boundingBox()));
      expect(l!.y).toBeGreaterThan(p!.y + p!.height - 1);
      expect(l!.height).toBeLessThan(p!.height);
      for (const other of [d!]) {
        const apart = l!.x + l!.width <= other.x || other.x + other.width <= l!.x || l!.y + l!.height <= other.y || other.y + other.height <= l!.y;
        expect(apart).toBe(true);
      }
      await link.click();
      await shown(page, '#inv-back');
    });

    test('online shortcut opens the same lobby by click, tap and keyboard @desktop @mobile', async ({ page, browserName }, info) => {
      const online = page.locator('#m-step1 [data-i18n="menu.main.online"]').locator('..');
      await expect(online).not.toHaveClass(/dim/);
      await expect(online).toHaveText('🌐 Online');
      await online.click();
      await shown(page, '#m-online');
      await expect(page.locator('#ol-speed .chip')).toHaveCount(2);
      const lobby = await page.locator('#m-online').innerText();
      await page.click('#ol-back');
      await shown(page, '#m-sub');   // Back goes to the parent route /play, not to home (menu navigation design note, section 1)
      await page.click('#m-sub-back');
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
        await shown(page, '#m-sub');
        await page.click('#m-sub-back');
        await shown(page, '#m-step1');
        await online.tap();
        await shown(page, '#m-online');
        expect(await page.locator('#m-online').innerText()).toBe(lobby);
      }
    });
  });
}

test('inventory buys and equips @desktop @mobile', async ({ page, browserName }) => {
  await expect(page.locator('#m-shop1')).toHaveCount(0);
  await page.locator('#m-inv1').focus();
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await page.keyboard.press(tab);
  await expect(page.locator('#m-replays1')).toBeFocused();
  await page.keyboard.press(tab);
  await expect(page.locator('#m-ach1')).toBeFocused();
  await page.locator('#m-inv1').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#m-replays1')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#m-ach1')).toBeFocused();

  await page.click('#settings-button');
  await page.locator('#c-purist .swt').click();
  await page.click('#m-settings-back');
  await expect(page.locator('#m-inv1')).toBeHidden();
  await expect(page.locator('#m-replays1')).toBeHidden();
  await page.click('#settings-button');
  await page.locator('#c-purist .swt').click();
  await page.locator('#c-lang .chip', { hasText: 'English' }).click();
  await page.click('#m-settings-back');
  await expect(page.locator('#m-inv1')).toBeVisible();
  await expect(page.locator('#m-replays1')).toBeVisible();

  await page.click('#m-inv1');
  await shown(page, '#m-inventory');
  await expect(page.locator('#inv-gold')).toHaveText('130');
  const cap = page.locator('.inv-main[data-part="cap"]');
  await cap.click();
  await expect(page.locator('#inv-buybar')).toBeVisible();
  await expect(cap.locator('..')).toHaveClass(/on/); // preview
  await expect(page.locator('#inv-gold')).toHaveText('130');
  await page.click('#inv-no');
  await expect(cap.locator('..')).not.toHaveClass(/on/);
  await cap.click();
  await page.click('#inv-buy');
  await expect(page.locator('#inv-buybar')).toBeHidden();
  await expect(page.locator('#inv-gold')).toHaveText('5');
  await expect(cap.locator('..')).toHaveClass(/on/);
  await expect(cap.locator('..')).not.toHaveClass(/locked/);
  await cap.click(); // unequip
  await expect(cap.locator('..')).not.toHaveClass(/on/);
  await cap.click(); // equip owned item
  await expect(cap.locator('..')).toHaveClass(/on/);
  await page.click('#inv-back');
  await shown(page, '#m-step1');
  await page.reload();
  await shown(page, '#m-step1');
  await page.click('#m-inv1');
  await expect(cap.locator('..')).toHaveClass(/on/);
  await expect(page.locator('#inv-gold')).toHaveText('5');
});

test('other quick shortcuts still open their setup screens @desktop @mobile', async ({ page }, info) => {
  await page.locator('[data-quick="bot"]').click();
  await shown(page, '#m-step2');
  await page.click('#m-back');
  await shown(page, '#m-sub');   // Back goes to the parent route /play, not to home (menu navigation design note, section 1)
  await page.click('#m-sub-back');
  await shown(page, '#m-step1');
  await page.locator('[data-quick="tournament"]').click();
  await shown(page, '#m-tour');
  await page.click('#t-back');
  await shown(page, '#m-sub');   // Back goes to the parent route /play, not to home (menu navigation design note, section 1)
  await page.click('#m-sub-back');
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
