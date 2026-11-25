import type { BuyStatus } from '../profile/shop';
import type { SeasonId } from '../data/seasons';
import { t } from '../i18n';
import { seasonKey } from './text-keys';
import { esc } from './dom';
import { cosmeticNameHtml } from './cosmetic-tiles';
import { itemLabel } from './item-label';
import type { FootAction } from './item-foot-model';

/** Button text and state per buy status. */
export function shopButton(s: BuyStatus): { label: string; disabled: boolean; level?: number } {
  if (s.kind === 'owned') return { label: t('screens.shop.owned'), disabled: true };
  if (s.kind === 'season') return { label: t(seasonKey(s.season)), disabled: true };
  if (s.kind === 'level') return { label: t('screens.inv.levelLocked', { n: s.level }), disabled: true, level: s.level };
  if (s.kind === 'short') return { label: t('screens.shop.short', { missing: s.missing }), disabled: true };
  return { label: t('screens.shop.buy'), disabled: false };
}

/**
 * A buyable button while the server decides (#1346 slice 4): no connection, or a purchase in flight. Any other button (owned, too
 * dear, equip) is returned as it is, so the local look never changes. Shop footer and wardrobe preview share it.
 */
export function liveButton<V extends { label: string; disabled: boolean }>(button: V, mode: 'local' | 'live' | 'offline', busy: boolean): V {
  if (button.disabled || mode === 'local') return button;
  if (mode === 'offline') return { ...button, label: t('screens.shop.needsConnection'), disabled: true };
  return busy ? { ...button, label: t('screens.shop.buying'), disabled: true } : button;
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
  const season = i.season && i.status.kind !== 'season' && !owned ? t(seasonKey(i.season)) : '';
  return {
    id: i.id, nameHtml: cosmeticNameHtml(itemLabel(i.id), i.id, 'foot'),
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
