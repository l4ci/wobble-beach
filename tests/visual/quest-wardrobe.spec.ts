import { expect, test } from '../support/test';
import type { Page } from '@playwright/test';
import { bootPage } from './boot-page';
import { PRESETS, unlockedWardrobe } from './presets';
import { editProfiles } from './seed-save';
import { BOOT_TIMEOUT_MS, waitForBuildBoot } from './wait-for-state';

/** A quest to wear something (#3313): the tap opens the wardrobe at the item, Back returns to the quest. */
const preset = editProfiles(unlockedWardrobe(PRESETS.playerGold), p => ({ ...p, inventory: ['bumps', 'cap:rot'] }));

const wearRow = (page: Page) => page.locator('[data-quest-wear]').first();

/** Opens Goals once so the day's board is saved, turns one quest into "wear the cap" and reloads. */
async function openGoalsWithWearQuest(page: Page): Promise<void> {
  await bootPage(page, { preset, clock: 'deterministic' });
  await page.addStyleTag({ content: '*, *::before, *::after { animation:none !important; transition:none !important; }' });
  await page.locator('#m-quests').click();
  await expect(page.locator('#quest-content [data-quest-row]').first()).toBeVisible();
  await page.evaluate(() => {
    const stats = JSON.parse(localStorage.getItem('bv.stats.prof0001')!);
    const quest = stats.quests.daily.quests.find((q: { slot: string }) => q.slot === 'B');
    Object.assign(quest, { typeId: 'D06', gold: 10, target: 1, progress: 0, distinct: [], params: { item: 'cap' } });
    localStorage.setItem('bv.stats.prof0001', JSON.stringify(stats));
  });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, BOOT_TIMEOUT_MS);
  await page.addStyleTag({ content: '*, *::before, *::after { animation:none !important; transition:none !important; }' });
  await page.locator('#m-quests').click();
  await expect(wearRow(page)).toBeVisible();
}

test('a wear quest opens the wardrobe at an owned colour and Back returns to it @desktop @mobile', async ({ page }) => {
  await openGoalsWithWearQuest(page);
  const id = (await wearRow(page).getAttribute('data-quest-wear'))!;
  const help = page.locator(`button.quest-info[data-quest-toggle="${id}"]`);
  await help.click();
  await expect(help).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#m-inventory')).toBeHidden();
  await help.click();

  for (const leave of ['button', 'history'] as const) {
    await wearRow(page).click();
    await expect(page.locator('#m-inventory')).toBeVisible();
    await expect(page).toHaveURL(/\/inventory/);
    await expect(page.locator('#inv-search-text')).toHaveValue('Cap');
    await expect(page.locator('#inv-grid [data-part="cap"]:not([data-id])')).toBeVisible();
    await expect(page.locator('#inv-foot').getByRole('button', { name: 'Equip' })).toBeEnabled();
    if (leave === 'button') await page.locator('#inv-back').click(); else await page.goBack();
    await expect(page.locator('#m-quests-screen')).toBeVisible();
    await expect(wearRow(page)).toBeFocused();
  }

  // Equipped from the wardrobe, the quest's item shows as worn on the next visit.
  await page.keyboard.press('Enter');
  await page.locator('#inv-foot').getByRole('button', { name: 'Equip' }).click();
  await page.locator('#inv-back').click();
  await wearRow(page).click();
  await expect(page.locator('#inv-grid .inv-tile.on [data-part="cap"]')).toBeVisible();
});
