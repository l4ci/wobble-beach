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
      await expect(page.locator('#m-step1 .logo')).toHaveAttribute('aria-label', 'Wobble Beach');
      await expect(page.locator('#version')).toHaveText(`v${readFileSync('VERSION', 'utf8').trim()}`);
      await page.click('#m-credits1');
      await shown(page, '#m-credits');
      await expect(page.locator('#m-credits .big')).toHaveText('Wobble Beach');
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

test('shop stays hidden through settings and menu returns; inventory buys and equips @desktop @mobile', async ({ page, browserName }) => {
  const shop = page.locator('#m-shop1');
  await expect(shop).toBeHidden();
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
  await page.locator('#c-purist .chip').nth(1).click();
  await page.click('#m-settings-back');
  await expect(shop).toBeHidden();
  await expect(page.locator('#m-inv1')).toBeHidden();
  await expect(page.locator('#m-replays1')).toBeHidden();
  await page.click('#settings-button');
  await page.locator('#c-purist .chip').first().click();
  await page.locator('#c-lang .chip', { hasText: 'English' }).click();
  await page.click('#m-settings-back');
  await expect(shop).toBeHidden();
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
  await expect(page.locator('#inv-gold')).toHaveText('30');
  await expect(cap.locator('..')).toHaveClass(/on/);
  await expect(cap.locator('..')).not.toHaveClass(/locked/);
  await cap.click(); // unequip
  await expect(cap.locator('..')).not.toHaveClass(/on/);
  await cap.click(); // equip owned item
  await expect(cap.locator('..')).toHaveClass(/on/);
  await page.click('#inv-back');
  await shown(page, '#m-step1');
  await expect(shop).toBeHidden();
  await page.reload();
  await shown(page, '#m-step1');
  await expect(shop).toBeHidden();
  await page.click('#m-inv1');
  await expect(cap.locator('..')).toHaveClass(/on/);
  await expect(page.locator('#inv-gold')).toHaveText('30');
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
    await expect(twoPlayer).toHaveAttribute('aria-disabled', 'true');
    await twoPlayer.click({ force: true }); // aria-disabled advertises the lock; the handler explains it
    await shown(page, '#m-step1');
    await expect(page.locator('#toast')).toBeVisible();
  } else {
    await twoPlayer.click();
    await shown(page, '#m-step2');
    await expect(page.locator('#m-slots')).toBeVisible();
  }
});
