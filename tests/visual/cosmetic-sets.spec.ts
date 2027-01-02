import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';
import { settleHome } from './menu-entry';
import { cosmeticSetById } from '../../src/data/cosmetic-sets';
import { activeSeasons } from '../../src/data/seasons';
import { setOffer } from '../../src/profile/cosmetic-sets';
import { editProfiles, ownOnly } from './seed-save';
import { pickTab } from './wardrobe-tabs';

// #1282 T5: the game passes the sets ports, so the Sets tab of the wardrobe works in the built game.
const DECEMBER = new Date(2026, 11, 15, 12), NOVEMBER = new Date(2026, 10, 15, 12);
const SANTA = cosmeticSetById('santa')!;

async function boot(page: Page, at: Date, opts: { gold: number; purist?: boolean; owned?: string[]; hook?: boolean }): Promise<void> {
  await page.clock.setFixedTime(at);
  const preset = editProfiles(PRESETS.playerGold, p => ({
    ...ownOnly(p, ['bumps', 'plain', 'sunglasses', ...(opts.owned ?? [])]), stats: { gold: opts.gold, goldEarned: opts.gold }, skin: { id: 'bumps', parts: ['sunglasses'] },
  }));
  await seedPage(page, { preset, missing: 'bv.identities' }, ({ purist }) => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    settings.lang = 'de'; settings.purist = purist;
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { purist: !!opts.purist });
  await page.goto(opts.hook ? '/dist/index.html?wbdebug=1' : '/dist/index.html');
  await settleHome(page);
}

/** What the game saved: the identity list and the stats document. */
const stored = (page: Page) => page.evaluate(() => {
  const p = JSON.parse(localStorage.getItem('bv.identities')!)[0] as { id: string; inventory: string[]; skin: { parts: string[] }; color: string };
  const gold = (JSON.parse(localStorage.getItem(`bv.stats.${p.id}`)!) as { gold: number }).gold;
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
  // #3321: a tap (here Enter) only previews; Equip puts the set on and the focus goes back to its card.
  const worn = (await storedProfile(page)).skin;
  await page.locator('#inv-grid [data-wear-set="santa"]').press('Enter');
  await expect(page.locator('#inv-foot #inv-buy')).toBeEnabled();
  expect((await storedProfile(page)).skin).toEqual(worn);
  await page.locator('#inv-foot #inv-buy').press('Enter');
  await expect(page.locator('#inv-grid [data-wear-set="santa"]')).toBeFocused();
  await expect(page.locator('#inv-foot #inv-buy')).toBeDisabled();
  // #1974: the set puts on its look as a whole; the worn sunglasses come off.
  await expect.poll(async () => (await storedProfile(page)).skin.parts).toEqual([...SANTA.items]);
});

// #2610: selecting a set that is not fully owned puts all its parts on the menu figure, never on the saved profile.
test('2610 an unowned set is tried on as a whole and the trial ends with the category @desktop', async ({ page }) => {
  await boot(page, DECEMBER, { gold: 1000, hook: true });
  const figure = () => page.evaluate(() => [...window.__wbDebug!.session().skins[0].parts].sort());
  await page.locator('#m-inv1').click();
  await page.locator('#inv-cats [data-chip="sets"]').click();
  await page.locator('#inv-grid [data-buy-set="santa"]').click();
  // The set's parts replace their slots; the worn sunglasses stay (a trial keeps other slots, unlike wearing an owned set).
  await expect.poll(figure).toEqual(['sunglasses', ...SANTA.items].sort());
  expect((await storedProfile(page)).skin.parts).toEqual(['sunglasses']);
  await pickTab(page, 'head-top');
  await expect.poll(figure).toEqual(['sunglasses']);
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
  await page.locator('#inv-foot #inv-buy').click();
  // #1944: the set's Lebkuchen colour is worn as the wobble colour, the four items as parts.
  const parts = set.items.filter(id => !id.startsWith('color:'));
  await expect.poll(async () => (await storedProfile(page)).skin.parts).toEqual(parts);   // #1974: the worn sunglasses come off
  expect((await storedProfile(page)).color).toBe('Lebkuchen');
  await page.screenshot({ path: test.info().outputPath('gingerbread-worn.png') });
});


test('out-of-season partly owned sets are hidden, the owned part stays a single item @desktop', async ({ page }) => {
  await boot(page, NOVEMBER, { gold: 1000, owned: ['santahat'] });
  await page.locator('#m-inv1').click();
  await page.locator('#inv-cats [data-chip="sets"]').click();
  await expect(page.locator('#inv-grid .inv-set').first()).toBeVisible();
  await expect(page.locator('#inv-grid .inv-set[data-set="santa"]')).toHaveCount(0);
  await pickTab(page, 'head-top');
  await expect(page.locator('#inv-grid .inv-tile:not(.locked) [data-part="santahat"]')).toBeVisible();
  expect(await storedGold(page)).toBe(1000);
});

// A colour equipped after a set was tried on or worn is the colour the profile keeps, the figure wears and a reload shows.
for (const variant of ['tried on', 'worn'] as const) {
  test(`set ${variant}, then another colour is equipped: it is saved and shown after reload @desktop`, async ({ page }) => {
    const set = cosmeticSetById('gingerbread')!;
    await boot(page, DECEMBER, { gold: 2000, owned: ['color:Raureif', ...variant === 'worn' ? set.items : []], hook: true });
    await page.locator('#m-inv1').click();
    await page.locator('#inv-cats [data-chip="sets"]').click();
    await page.locator(`#inv-grid [data-${variant === 'worn' ? 'wear' : 'buy'}-set="gingerbread"]`).click();
    await pickTab(page, 'seasonal:winter');
    await page.locator('#inv-grid [data-part="Raureif"]').click();
    await page.locator('#inv-foot #inv-buy').click();
    await expect.poll(async () => (await storedProfile(page)).color).toBe('Raureif');
    expect(await page.evaluate(() => window.__wbDebug!.session().resolvedColor[0])).toBe('Raureif');
    await page.reload();
    expect((await storedProfile(page)).color).toBe('Raureif');
  });
}
