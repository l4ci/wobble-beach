import { expect, test } from '@playwright/test';

// Keep these measurements usable on the base as well as the branch.
for (const [id, gridId, cardSelector, regularClass] of [
  ['shop-sets', 'shop-grid', '.shop-set[data-part="set:santa"]', 'shopitem'],
  ['wardrobe-sets', 'inv-grid', '.inv-set[data-set="santa"]', 'inv-tile'],
] as const) {
  test(`${id}: one dressed wobble, item-sized card and rarest-part border (#1816)`, async ({ page }, info) => {
    await page.goto(`/tools/ui-library/index.html?case=${id}&verify=off&viewport=390x844`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    await page.frameLocator('iframe[title="Production UI preview"]').locator('.cardwrap').screenshot({ path: info.outputPath('set-cards.png') });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    const facts = await frame.locator(`#${gridId}`).evaluate((grid, { cardSelector, regularClass }) => {
      const card = grid.querySelector<HTMLElement>(cardSelector)!;
      const peer = document.createElement('div'); peer.className = regularClass;
      peer.innerHTML = regularClass === 'shopitem' ? '<canvas class="ic"></canvas><span class="cosmetic-name"><b>Item</b></span><small>100 Gold</small>' : '<button class="inv-main"><canvas></canvas><span class="cosmetic-name"><b>Item</b></span></button>';
      grid.insertBefore(peer, card);
      const a = card.getBoundingClientRect(), b = peer.getBoundingClientRect();
      const result = { canvas: card.querySelectorAll('canvas').length, width: a.width, height: a.height, regularWidth: b.width, regularHeight: b.height, rarity: card.dataset.rarity ?? null };
      peer.remove(); return result;
    }, { cardSelector, regularClass });
    console.log(`MEASURE ${id} ${JSON.stringify(facts)}`);
    expect(facts.canvas).toBe(1);
    expect(facts.width).toBeCloseTo(facts.regularWidth, 1);
    expect(facts.height).toBeCloseTo(facts.regularHeight, 1);
    expect(facts.rarity).toBe('pearl');
    const card = frame.locator(`#${gridId} ${cardSelector}`).first();
    await expect(card.locator('canvas[data-set-thumb]')).toHaveAttribute('data-set-thumb', 'santahat santabeard santaoutfit');
    await expect(card).toContainText('Weihnachtsmütze:');
    await expect(card).toContainText('Weißer Weihnachtsbart:');
    await expect(card).toContainText('Weihnachtsmannanzug:');
  });
}
