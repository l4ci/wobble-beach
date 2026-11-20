import type { BuyStatus } from '../profile/shop';
import type { SeasonId } from '../data/seasons';
import { t, textKey } from '../i18n';
import { esc } from './dom';
import { cosmeticNameHtml } from './cosmetic-tiles';
import { itemLabel } from './item-label';
import type { FootAction } from './item-foot-model';

/** Button text and state per buy status. */
export function shopButton(s: BuyStatus): { label: string; disabled: boolean; level?: number } {
  if (s.kind === 'owned') return { label: t('screens.shop.owned'), disabled: true };
  if (s.kind === 'season') return { label: t(textKey(`screens.shop.season.${s.season}`)), disabled: true };
  if (s.kind === 'level') return { label: t('screens.inv.levelLocked', { n: s.level }), disabled: true, level: s.level };
  if (s.kind === 'short') return { label: t('screens.shop.short', { missing: s.missing }), disabled: true };
  return { label: t('screens.shop.buy'), disabled: false };
}

/** The shared compact footer of shop and wardrobe (#1237): everything the name line and the primary button show. */
export interface ItemFootView {
  id: string;
  /** Item name with its rarity badge. */
  nameHtml: string;
  /** Empty for an owned item: only the shop and an unowned trial item carry a price. */
  priceText: string;
  priceShort: boolean;
  action: FootAction;
  label: string;
  disabled: boolean;
}
export interface ItemFootInput { id: string; status: BuyStatus; action: FootAction; price: number; season?: SeasonId }

export function itemFootView(i: ItemFootInput): ItemFootView {
  const owned = i.action === 'equip' || i.action === 'equipped';
  const b = shopButton(i.status);
  const price = i.status.kind === 'level' ? t('screens.inv.levelLocked', { n: i.status.level }) : t('screens.common.gold', { n: i.price });
  // Out of season the disabled button carries the season; during its sale the price does.
  const season = i.season && i.status.kind !== 'season' && !owned ? t(textKey(`screens.shop.season.${i.season}`)) : '';
  return {
    id: i.id, nameHtml: cosmeticNameHtml(itemLabel(i.id), i.id),
    priceText: owned ? '' : season ? `${price} · ${season}` : price,
    priceShort: i.status.kind === 'short', action: i.action,
    label: i.action === 'equip' ? t('screens.inv.equip') : i.action === 'equipped' ? t('screens.inv.equipped') : b.label,
    disabled: i.action === 'equipped' || i.action === 'blocked' || (i.action === 'buy' && b.disabled),
  };
}

/** Name line shared by both screens; `ids` lets the wardrobe keep its element ids. */
export function itemFootLineHtml(v: ItemFootView, ids: { name?: string; price?: string } = {}): string {
  const id = (key: string | undefined) => key ? ` id="${key}"` : '';
  return `<span class="item-foot-name"${id(ids.name)}>${v.nameHtml}</span><span class="shop-price${v.priceShort ? ' short' : ''} item-foot-price"${id(ids.price)}>${esc(v.priceText)}</span>`;
}
