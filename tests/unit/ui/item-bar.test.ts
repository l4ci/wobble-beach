import { describe, expect, it } from 'vitest';
import { t } from '../../../src/i18n';
import { priceOf } from '../../../src/data/rarity';
import { itemBarHtml, itemFootView, type ItemBarView } from '../../../src/ui/item-foot';

// The one selected-item bar across wardrobe category and showcase tabs (#1683, #2296).
const IDS = { strip: 'bar-strip', name: 'bar-name', price: 'bar-price', buy: 'bar-buy', cancel: 'bar-no' } as const;
const line = { nameHtml: '<span class="cosmetic-name"><b>Cap</b></span>', priceText: '60 gold', priceShort: false };
const view = (over: Partial<ItemBarView> = {}): ItemBarView => ({ strip: null, line, button: { label: 'Buy', disabled: false, data: {} }, ...over });
const stripTag = (html: string) => /<div[^>]*id="bar-strip"[^>]*>/.exec(html)![0];

describe('itemBarHtml', () => {
  it('renders a given strip, visible, with the name line beside it', () => {
    const html = itemBarHtml(view({ strip: '<button class="inv-sw" data-id="cap:rot"></button>' }), IDS);
    expect(stripTag(html)).not.toMatch(/ hidden/);
    expect(html).toContain('<button class="inv-sw" data-id="cap:rot"></button></div>');
    expect(html).toContain('<span class="item-foot-name" id="bar-name"><span class="cosmetic-name"><b>Cap</b></span></span>');
    expect(html).toMatch(/id="bar-price">60 gold</);
  });

  it('explains earning gold beside an unaffordable purchase in the shared bar', () => {
    const html = itemBarHtml(view({ line: { ...line, priceShort: true }, button: { label: 'Too dear', disabled: true, data: {} } }), IDS);
    expect(html).toContain('class="item-bar-earning"');
    expect(html).toContain('aria-describedby="bar-buy-earning"');
    expect(html).toContain('id="bar-buy-earning"');
    expect(html).toContain('Matches, Quests und erste Karrieresiege');
    expect(html).toContain('+100 Gold');
    expect(html).toContain('abgeschlossenen Sieg gegen einen Bot oder online');
    expect(itemBarHtml(view(), IDS)).not.toContain('item-bar-earning');
  });

  it('leaves out the earning hint for a profile that has bought an item (#2404)', () => {
    const short = { line: { ...line, priceShort: true }, button: { label: 'Too dear', disabled: true, data: {} } };
    const html = itemBarHtml(view({ ...short, earning: false }), IDS);
    expect(html).not.toContain('item-bar-earning');
    expect(html).not.toContain('aria-describedby');
    expect(html).toMatch(/class="item-foot-price short" id="bar-price">/);
    expect(html).toMatch(/id="bar-buy" disabled>Too dear</);
    expect(itemBarHtml(view({ ...short, earning: true }), IDS)).toContain('aria-describedby="bar-buy-earning"');
  });

  it('hides an empty strip when there are no colours', () => {
    expect(stripTag(itemBarHtml(view(), IDS))).toMatch(/ hidden>$/);
  });

  it('turns the button data into data-* attributes and marks a disabled button', () => {
    const html = itemBarHtml(view({ button: { label: 'Too dear', disabled: true, data: { 'buy-set': 'elf' } } }), IDS);
    expect(html).toMatch(/id="bar-buy" data-buy-set="elf" disabled>Too dear</);
  });

  it('keeps the place of a hidden Cancel and renders no Cancel when the screen has none', () => {
    expect(itemBarHtml(view({ cancel: false }), IDS)).toMatch(/data-foot-icon="cancel" title="[^"]+" id="bar-no" style="visibility:hidden">/);
    expect(itemBarHtml(view({ cancel: true }), IDS)).toMatch(/data-foot-icon="cancel" title="[^"]+" id="bar-no">/);
    expect(itemBarHtml(view(), IDS)).not.toContain('bar-no');
  });

  it('names the owned state on the price line of an owned item', () => {
    const foot = itemFootView({ id: 'cap', status: { kind: 'owned' }, action: 'equip', price: priceOf('cap') });
    expect(foot.priceText).toBe(t('screens.shop.owned'));
    expect(itemBarHtml(view({ line: foot }), IDS)).toContain(`id="bar-price">${t('screens.shop.owned')}<`);
  });

  it('names the price of a level-locked item; its button names the level (#2804)', () => {
    const foot = itemFootView({ id: 'crown', status: { kind: 'level', level: 30 }, action: 'blocked', price: priceOf('crown') });
    expect(foot.priceText).toBe(t('screens.common.gold', { n: priceOf('crown') }));
    expect(foot.label).toBe(t('screens.inv.levelLocked', { n: 30 }));
  });

  it('keeps the level on the price line of a milestone reward, which is never sold', () => {
    const foot = itemFootView({ id: 'cap:gold', status: { kind: 'level', level: 10 }, action: 'blocked', price: 0 });
    expect(foot.priceText).toBe(t('screens.inv.levelLocked', { n: 10 }));
  });
});
