import { FIRST_WIN_GOLD } from '../data/economy';
import type { BuyStatus } from '../profile/shop';
import type { SeasonId } from '../data/seasons';
import { t } from '../i18n';
import { seasonKey } from './text-keys';
import { esc } from './dom';
import { cosmeticNameHtml } from './cosmetic-tiles';
import { itemLabel } from './item-label';
import type { FootAction } from './item-foot-model';

/** Button text and state per buy status. With a `price`, the Buy button names it (#3262). */
export function shopButton(s: BuyStatus, price?: number): { label: string; disabled: boolean; level?: number } {
  if (s.kind === 'owned') return { label: t('screens.shop.owned'), disabled: true };
  if (s.kind === 'season') return { label: t(seasonKey(s.season)), disabled: true };
  if (s.kind === 'level') return { label: t('screens.inv.levelLocked', { n: s.level }), disabled: true, level: s.level };
  if (s.kind === 'short') return { label: t('screens.shop.short', { missing: s.missing }), disabled: true };
  return { label: price === undefined ? t('screens.shop.buy') : t('screens.shop.buyFor', { n: price }), disabled: false };
}

/**
 * A buyable button while the server decides (#1346 slice 4): no connection, or a purchase in flight. Any other button (owned, too
 * dear, equip) is returned as it is, so the local look never changes. Wardrobe item and set purchases share it.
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
  /** The price, or "Owned" for an owned item (#1683): the line names the owned state in every screen. */
  priceText: string;
  /** What the name line keeps while the button names the price: the season of a seasonal item, else nothing. */
  besidePrice: string;
  priceShort: boolean;
  action: FootAction;
  label: string;
  disabled: boolean;
}
export interface ItemFootInput { id: string; status: BuyStatus; action: FootAction; price: number; season?: SeasonId }

export function itemFootView(i: ItemFootInput): ItemFootView {
  const owned = i.action === 'equip' || i.action === 'equipped';
  const b = shopButton(i.status, i.price);
  // A level-locked item names its price here and its level on the button (#2804); a milestone reward (price 0) is never sold.
  const price = i.status.kind === 'level' && !i.price ? t('screens.inv.levelLocked', { n: i.status.level }) : t('screens.common.gold', { n: i.price });
  // Out of season the disabled button carries the season; during its sale the price does.
  const season = i.season && i.status.kind !== 'season' && !owned ? t(seasonKey(i.season)) : '';
  return {
    id: i.id, nameHtml: cosmeticNameHtml(itemLabel(i.id), i.id, 'foot'),
    priceText: owned ? t('screens.shop.owned') : season ? `${price} · ${season}` : price,
    besidePrice: season,
    priceShort: i.status.kind === 'short', action: i.action,
    label: i.action === 'equip' ? t('screens.inv.equip') : i.action === 'equipped' ? t('screens.inv.equipped') : b.label,
    disabled: i.action === 'equipped' || i.action === 'blocked' || (i.action === 'buy' && b.disabled),
  };
}

/** The name line's content: name and price, and for a set (#1966) the struck-through sum of its missing parts and the saving. */
export type ItemFootLine = Pick<ItemFootView, 'nameHtml' | 'priceText' | 'priceShort'> & { fullText?: string; saveText?: string };
/** Name line shared by both screens; `ids` lets the wardrobe keep its element ids. */
export function itemFootLineHtml(v: ItemFootLine, ids: { name?: string; price?: string } = {}): string {
  const id = (key: string | undefined) => key ? ` id="${key}"` : '';
  return `<span class="item-foot-name"${id(ids.name)}>${v.nameHtml}</span><span class="item-foot-price${v.priceShort ? ' short' : ''}"${id(ids.price)}>${esc(v.priceText)}</span>` +
    (v.fullText ? `<s class="item-foot-full">${esc(v.fullText)}</s>` : '') + (v.saveText ? `<span class="item-foot-save">${esc(v.saveText)}</span>` : '');
}

/** Element ids of one screen's selected-item bar; the screens keep the ids their tests and focus code already use. */
export interface ItemBarIds { strip: string; row?: string; line?: string; name?: string; price?: string; buy: string; cancel?: string }
/** What the bar shows: the colour swatches or a set's parts (null: no strip), the name line, the primary button and, in the wardrobe, Cancel. */
export interface ItemBarView {
  strip: string | null;
  /** The strip's accessible name; default: the colour choice. A set's strip lists its parts (#1966). */
  stripLabel?: string;
  line: ItemFootLine;
  /** `data` becomes the button's `data-*` attributes (kebab-case keys), e.g. `{ buy: id }` → `data-buy`. Null: nothing to confirm yet (#2687). */
  button: { label: string; disabled: boolean; data: Readonly<Record<string, string>> } | null;
  /** Undefined: the screen has no Cancel. False keeps its place (#1556), so the primary button does not move. */
  cancel?: boolean;
  /** False leaves out the earning hint below an unaffordable price: a profile that has bought an item knows how gold is earned (#2404). */
  earning?: boolean;
}

const idAttr = (key: string | undefined) => key ? ` id="${key}"` : '';
/** The bar's parts: the colour strip, then `before` and `after` around the screen's own side action in the button row. */
function itemBarParts(v: ItemBarView, ids: ItemBarIds): { strip: string; before: string; after: string; earning: string } {
  const earningId = v.line.priceShort && v.earning !== false ? `${ids.buy}-earning` : undefined;
  const data = Object.entries(v.button?.data ?? {}).map(([key, value]) => ` data-${key}="${esc(value)}"`).join('');
  const no = esc(t('screens.inv.no'));
  return {
    strip: `<div class="item-bar-strip" role="group" aria-label="${esc(v.stripLabel ?? t('screens.shop.colors'))}"${idAttr(ids.strip)}${v.strip === null ? ' hidden' : ''}>${v.strip ?? ''}</div>`,
    before: `<div class="item-foot-line"${idAttr(ids.line)}>${itemFootLineHtml(v.line, ids)}</div>`,
    after: (ids.cancel && v.cancel !== undefined ? `<button type="button" class="item-bar-cancel"${idAttr(ids.cancel)} data-foot-icon="cancel" title="${no}"${v.cancel ? '' : ' style="visibility:hidden"'}>${no}</button>` : '') +
      (v.button ? `<button type="button" class="primary item-bar-buy"${idAttr(ids.buy)}${earningId ? ` aria-describedby="${earningId}"` : ''}${data}${v.button.disabled ? ' disabled' : ''}>${esc(v.button.label)}</button>` : ''),
    earning: earningId ? `<p class="item-bar-earning" id="${earningId}">${esc(t('screens.shop.earning', { n: FIRST_WIN_GOLD }))}</p>` : '',
  };
}
/**
 * The selected-item bar of the wardrobe (#1683): the name line (name, rarity, price or owned state) over a colour strip and one row
 * by the footer rule of components/foot-bar.css: the screen's side action, Cancel and the primary button. Earning guidance follows when
 * the price is unaffordable and the profile has bought nothing yet. One markup (this) and one stylesheet (`.item-bar` in
 * profile-credits.css); the screen's footer element carries the `item-bar` class and takes this as its content.
 */
export function itemBarHtml(v: ItemBarView, ids: ItemBarIds): string {
  const p = itemBarParts(v, ids);
  return p.strip + `<div class="item-bar-row actions"${idAttr(ids.row)}>${p.before}${p.after}</div>${p.earning}`;
}

/**
 * Fills the screen's bar element. A `.rarity-help` in its button row is the screen's own side action: it stays in place (it keeps its
 * focus and its open panel), and with `idle` the bar stays while nothing is chosen, with that text on a disabled main button (#3262).
 * Without both, a null view hides the bar. The strip keeps its sideways scroll across renders.
 */
export function renderItemBar(bar: HTMLElement, v: ItemBarView | null, ids: ItemBarIds, idle?: string): void {
  const scroll = bar.querySelector<HTMLElement>(`#${ids.strip}`)?.scrollLeft ?? 0;
  const lead = bar.querySelector<HTMLElement>('.rarity-help'), row = lead?.parentElement;
  bar.hidden = !v && idle === undefined;
  bar.classList.toggle('idle', !v);
  bar.classList.toggle('has-strip', !!v && v.strip !== null);
  if (lead && row) {
    const p = v ? itemBarParts(v, ids)
      : { strip: '', before: '', after: `<button type="button" class="primary item-bar-buy" disabled>${esc(idle ?? '')}</button>`, earning: '' };
    for (const node of [...row.children, ...bar.children]) if (node !== lead && node !== row) node.remove();
    row.insertAdjacentHTML('beforebegin', p.strip);
    lead.insertAdjacentHTML('beforebegin', p.before);
    lead.insertAdjacentHTML('afterend', p.after);
    row.insertAdjacentHTML('afterend', p.earning);
    if (v && ids.row) row.id = ids.row; else row.removeAttribute('id');
  } else bar.innerHTML = v ? itemBarHtml(v, ids) : '';
  const strip = v?.strip !== null ? bar.querySelector<HTMLElement>(`#${ids.strip}`) : null;
  if (strip) strip.scrollLeft = scroll;
}
