import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { cosmeticSetById } from '../../src/data/cosmetic-sets';
import { activeSeasons } from '../../src/data/seasons';
import { setOffer } from '../../src/profile/cosmetic-sets';

// #1282 T5: the game passes the sets ports, so the Sets tab of the wardrobe works in the built game.
const DECEMBER = new Date(2026, 11, 15, 12), NOVEMBER = new Date(2026, 10, 15, 12);
const SANTA = cosmeticSetById('santa')!;

async function boot(page: Page, at: Date, opts: { gold: number; purist?: boolean; owned?: string[] }): Promise<void> {
  await page.clock.setFixedTime(at);
  await seedPage(page, { preset: PRESETS.playerGold, missing: 'bv.identities' }, ({ gold, purist, owned }) => {
    const profiles = JSON.parse(localStorage.getItem('bv.profiles')!);
    profiles[0].stats = { gold, goldEarned: gold };
    profiles[0].skin = { id: 'bumps', parts: ['sunglasses'] };
    profiles[0].inventory = ['bumps', 'plain', 'sunglasses', ...owned];
    localStorage.setItem('bv.profiles', JSON.stringify(profiles));
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    settings.lang = 'de'; settings.purist = purist;
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { gold: opts.gold, purist: !!opts.purist, owned: opts.owned ?? [] });
  await page.goto('/dist/index.html');
}

/** What the game saved (the identity list and the stats document), else the seeded profile it has not rewritten yet. */
const stored = (page: Page) => page.evaluate(() => {
  const saved = localStorage.getItem('bv.identities');
  const p = JSON.parse(saved ?? localStorage.getItem('bv.profiles')!)[0] as { id: string; inventory: string[]; skin: { parts: string[] }; color: string; stats?: { gold: number } };
  const gold = saved ? (JSON.parse(localStorage.getItem(`bv.stats.${p.id}`)!) as { gold: number }).gold : p.stats!.gold;
  return { inventory: p.inventory, skin: p.skin, color: p.color, gold };
});
const storedProfile = async (page: Page) => { const { inventory, skin, color } = await stored(page); return { inventory, skin, color }; };
const storedGold = async (page: Page) => (await stored(page)).gold;

test('1282 buy Santa as a set, keep it after reload and wear it @desktop', async ({ page }) => {
  const { y, m, d } = { y: DECEMBER.getFullYear(), m: DECEMBER.getMonth() + 1, d: DECEMBER.getDate() };
  const price = setOffer(['bumps', 'plain', 'sunglasses'], SANTA, activeSeasons(y, m, d)).price;
  expect(price).toBeGreaterThan(0);
  await boot(page, DECEMBER, { gold: 1000 });
  await page.locator('#m-inv1').click();
  await page.locator('#inv-cats [data-chip="sets"]').click();
  await page.locator('#inv-grid [data-buy-set="santa"]').click();
  await page.locator('#inv-foot #inv-buy').click();
  await expect(page.locator('.toast-item[data-title="Komplett eingekleidet"]')).toHaveCount(1);   // the "1 set" step
  await expect(page.locator('#inv-gold')).toHaveText(String(1000 - price));   // the set price, deducted once
  expect((await storedProfile(page)).inventory).toEqual(expect.arrayContaining([...SANTA.items]));
  expect(await storedGold(page)).toBe(1000 - price);

  await page.reload();
  await expect(page.locator('#m-inventory')).toBeVisible();
  expect((await storedProfile(page)).inventory).toEqual(expect.arrayContaining([...SANTA.items]));
  await expect(page.locator('#m-gold')).toContainText(String(1000 - price));
  await page.locator('#inv-cats [data-chip="sets"]').click();
  await expect(page.locator('#inv-grid .inv-set[data-set="santa"]')).toHaveClass(/complete/);
  await page.locator('#inv-grid [data-wear-set="santa"]').click();
  // #1974: the set puts on its look as a whole; the worn sunglasses come off.
  await expect.poll(async () => (await storedProfile(page)).skin.parts).toEqual([...SANTA.items]);
});

test('1282 too little gold changes nothing; November hides unowned seasonal sets @desktop', async ({ page }) => {
  await boot(page, DECEMBER, { gold: 10 });
  expect(await storedGold(page)).toBe(10);
  await page.locator('#m-inv1').click();
  await page.locator('#inv-cats [data-chip="sets"]').click();
  await page.locator('#inv-grid [data-buy-set="santa"]').click();
  await expect(page.locator('#inv-foot #inv-buy')).toBeDisabled();
  for (const id of SANTA.items) expect((await storedProfile(page)).inventory).not.toContain(id);
  expect(await storedGold(page)).toBe(10);

  await page.clock.setFixedTime(NOVEMBER);
  await page.reload();
  await expect(page.locator('#m-inventory')).toBeVisible();
  await expect(page.locator('#inv-cats [data-chip="featured"]')).toBeVisible();
  await page.locator('#inv-cats [data-chip="sets"]').click();
  const knight = page.locator('#inv-grid .inv-set[data-set="knight"]');
  // #2297: this fresh profile starts with locked Pearl hidden; revealing it does not bypass the season or level gates.
  await expect(knight).toHaveCount(0);
  await page.locator('#inv-rarity-help .helpbtn').click();
  await page.locator('[data-filter-rarity="pearl"]').check();
  await page.keyboard.press('Escape');
  await expect(knight).toBeVisible();
  await expect(page.locator('#inv-grid .inv-set[data-set="santa"]')).toHaveCount(0);
  await expect(page.locator('#inv-grid .inv-set[data-set="snowman"]')).toHaveCount(0);
  await knight.locator('[data-buy-set="knight"]').click();
  await expect(page.locator('#inv-foot #inv-buy')).toBeDisabled();
  await expect(page.locator('#inv-foot #inv-buy')).toContainText('30');
  expect(await storedGold(page)).toBe(10);
});

test('1282 Purist hides the wardrobe, and so every set price @desktop', async ({ page }) => {
  await boot(page, DECEMBER, { gold: 1000, purist: true });
  await expect(page.locator('#m-shop1')).toHaveCount(0);
  await expect(page.locator('#m-inv1')).toBeHidden();
});

test('1856 buy and wear the Gingerbread Christmas set in the built game @desktop', async ({ page }) => {
  const set = cosmeticSetById('gingerbread')!;
  const price = setOffer([], set, activeSeasons(2026, 12, 15)).price;
  await boot(page, DECEMBER, { gold: 2000 });
  await page.locator('#m-inv1').click();
  await page.locator('#inv-cats [data-chip="sets"]').click();
  const card = page.locator('#inv-grid .inv-set[data-set="gingerbread"]');
  await expect(card).toContainText('Lebkuchen');
  await card.locator('[data-buy-set="gingerbread"]').click();
  await page.locator('#inv-foot #inv-buy').click();
  await expect.poll(async () => (await storedProfile(page)).inventory).toEqual(expect.arrayContaining([...set.items]));
  expect(await storedGold(page)).toBe(2000 - price);
  await page.reload();
  await expect(page.locator('#m-inventory')).toBeVisible();
  await page.locator('#inv-cats [data-chip="sets"]').click();
  await page.locator('#inv-grid [data-wear-set="gingerbread"]').click();
  // #1944: the set's Lebkuchen colour is worn as the wobble colour, the four items as parts.
  const parts = set.items.filter(id => !id.startsWith('color:'));
  await expect.poll(async () => (await storedProfile(page)).skin.parts).toEqual(parts);   // #1974: the worn sunglasses come off
  expect((await storedProfile(page)).color).toBe('Lebkuchen');
  await page.screenshot({ path: test.info().outputPath('gingerbread-worn.png') });
});


test('out-of-season partly owned sets stay visible without a price or Buy action @desktop', async ({ page }) => {
  await boot(page, NOVEMBER, { gold: 1000, owned: ['santahat'] });
  await page.locator('#m-inv1').click();
  await page.locator('#inv-cats [data-chip="sets"]').click();
  const card = page.locator('#inv-grid .inv-set[data-set="santa"]');
  await expect(card).toBeVisible();
  await expect(card.locator('.inv-main')).toHaveCount(1);
  await expect(card.locator('button, [data-buy-set], .inv-set-prices')).toHaveCount(0);
  await expect(card).not.toContainText(/Gold|Kaufen/);
  await expect(page.locator('#inv-foot')).toBeHidden();
  expect(await storedGold(page)).toBe(1000);
});
