import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

for (const [locale, neck, body] of [['de-DE', 'Hals', 'Körper'], ['en-US', 'Neck', 'Body']] as const) {
  test.describe(locale, () => {
    test.use({ locale });
    test('separate neck/body categories equip together and persist @desktop @mobile', async ({ page }) => {
      await page.addInitScript(preset => {
        for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
        const profiles = JSON.parse(localStorage.getItem('bv.profiles')!);
        profiles[0].stats.gold = 420; profiles[0].stats.goldEarned = 420; // 110 + 110 + 200: exactly enough for the three gold chains.
        profiles[0].inventory = ['bumps', 'lei', 'leatherbelt', 'piratebelt'];
        profiles[0].skin = { id: 'bumps', parts: [] };
        localStorage.setItem('bv.profiles', JSON.stringify(profiles));
      }, PRESETS.playerGold);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/dist/index.html');
      await page.click('#m-inv1');
      await expect(page.locator('[data-chip="neck"]')).toContainText(neck);
      await expect(page.locator('[data-chip="body"]')).toContainText(body);
      await expect(page.locator('[data-chip="waist"]')).toHaveCount(0);
      for (const cat of await page.locator('#inv-cats .chip').all()) {
        expect(await cat.evaluate(e => e.scrollWidth <= e.clientWidth), await cat.innerText()).toBe(true);
      }
      await page.click('[data-chip="neck"]');
      await page.click('.inv-main[data-part="lei"]');
      await page.click('#inv-buy');   // selecting only previews; Equip wears it (#1237)
      await page.click('[data-chip="body"]');
      await page.click('.inv-main[data-part="leatherbelt"]');
      await page.click('#inv-buy');
      const parts = () => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].skin.parts);
      await expect.poll(parts).toEqual(['lei', 'leatherbelt']);
      await page.click('.inv-main[data-part="piratebelt"]');
      await page.click('#inv-buy');
      await expect.poll(parts).toEqual(['lei', 'piratebelt']);
      await page.click('[data-none="body"]');
      await expect.poll(parts).toEqual(['lei']);
      await page.click('.inv-main[data-part="leatherbelt"]');
      await page.click('#inv-buy');
      await page.click('[data-chip="neck"]');
      await page.click('.inv-main[data-part="goldchain"]');
      await expect.poll(parts).toEqual(['lei', 'leatherbelt']); // preview stays out of the save
      await page.click('#inv-buy');
      await expect.poll(parts).toEqual(['leatherbelt', 'goldchain']);
      for (const id of ['goldchain:silber', 'goldchain:roségold']) {
        await page.locator(`.inv-sw[data-id="${id}"]`).click();
        await page.click('#inv-buy');
        await expect.poll(parts).toEqual(['leatherbelt', id]);
      }
      await expect(page.locator('#inv-gold')).toHaveText('0');
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0]);
      expect(saved.inventory).toEqual(['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'lei', 'leatherbelt', 'piratebelt', 'ball:beach', 'goldchain', 'goldchain:silber', 'goldchain:roségold']); // #273 grants the free logo and the preset's selected legacy ball; the migration puts the five free colours right after them
    });
  });
}
