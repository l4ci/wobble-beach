import { describe, expect, it } from 'vitest';
import { SHOP_CATEGORIES, nextShopTab, shopCategoryItems, shopTabs, type ShopTabId } from '../../../src/profile/shop';

const all = shopCategoryItems('color').concat(...SHOP_CATEGORIES.slice(1).map(c => shopCategoryItems(c))).map(i => i.id);

describe('shopTabs', () => {
  it('lists Featured and every category while nothing is bought', () => {
    expect(shopTabs([])).toEqual(['featured', ...SHOP_CATEGORIES]);
  });
  it('drops a category once every item of it is bought', () => {
    const tabs = shopTabs(shopCategoryItems('ball').map(i => i.id));
    expect(tabs).not.toContain('ball');
    expect(tabs).toContain('color');
  });
  it('is empty when everything is bought', () => {
    expect(shopTabs(all)).toEqual([]);
  });
});

describe('nextShopTab', () => {
  const visible: ShopTabId[] = ['featured', 'color', 'hair', 'body'];
  it('keeps a tab that is still visible', () => expect(nextShopTab('hair', visible)).toBe('hair'));
  it('moves to the next visible tab after an emptied one', () => expect(nextShopTab('ball', visible)).toBe('hair'));
  it('moves to the previous visible tab when the emptied one was the last', () => expect(nextShopTab('neck', ['featured', 'color', 'hair'])).toBe('hair'));
  it('moves from an emptied Featured to the first category', () => expect(nextShopTab('featured', ['color', 'hair'])).toBe('color'));
  it('is null when nothing is left', () => expect(nextShopTab('color', [])).toBeNull());
});
