import { ballById } from '../../data/balls';
import { BALL_STYLES, ballThumb } from '../../render/ball-styles';
import { drawItemThumb } from '../../render/skins/thumbnail';
import { paletteFor } from '../../data/colors';
import type { SessionQuery, SessionView, UiActions } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { $, closestTarget, esc, replay } from '../dom';
import { SHOP_CATEGORIES, buyStatus, featuredShop, shopCategoryItems, shopGroups, type BuyStatus, type ShopCategory, type ShopGroup } from '../../profile/shop';
import { colorOfItem, cosmeticById, type CosmeticItem, type Item } from '../../data/items';
import { CATEGORY_TABS, colorBackground, variantSwatchHtml } from '../cosmetic-tiles';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t, textKey } from '../../i18n';
import { itemLabel, variantName } from '../item-label';

const HTML = `<div id="m-shop" class="cv" hidden>
      <div class="shopgold"><span data-i18n="screens.common.yourGold"></span><b id="shop-gold" aria-live="polite">0</b></div>
      <div class="shop-cats" id="shop-cats"></div>
      <div class="shopgrid" id="shop-grid"></div>
      <div class="actions"><button id="shop-back" class="primary" data-i18n="screens.common.back"></button></div>
    </div>`;

export const SHOP_DEF: ScreenDef = { id: 'm-shop', group: 'menu', primary: 'shop-back' };

/** Default tab: newest release and the seasonal offer (#1061). */
export const FEATURED = 'featured';
export type ShopTab = typeof FEATURED | ShopCategory;
const tabOf = (v: string | undefined): ShopTab | undefined => v === FEATURED ? FEATURED : SHOP_CATEGORIES.find(c => c === v);

export { itemLabel, variantName };

/** Button-Text und -Zustand je Kaufstatus. */
export function shopButton(s: BuyStatus): { label: string; disabled: boolean; level?: number } {
  if (s.kind === 'owned') return { label: t('screens.shop.owned'), disabled: true };
  if (s.kind === 'season') return { label: t(textKey(`screens.shop.season.${s.season}`)), disabled: true };
  if (s.kind === 'level') return { label: t('screens.inv.levelLocked', { n: s.level }), disabled: true, level: s.level };
  if (s.kind === 'short') return { label: t('screens.shop.short', { missing: s.missing }), disabled: true };
  return { label: t('screens.shop.buy'), disabled: false };
}

export interface ShopHandle extends ScreenHandle { open(tab?: ShopTab): void }

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ShopPorts {
  query?: Partial<Pick<SessionQuery, 'itemSeasons' | 'blobColor'>>;
  /** Optional catalog context for library samples; production uses ITEMS. */
  catalog?: readonly Item[];
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'buyItem'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
}

/** Shop: Featured first, then the wardrobe categories; buying goes through the shared `buyItem` action. */
export function mountShop(root: HTMLElement, ctx: ShopPorts): ShopHandle {
  const el = insertCard(root, SHOP_DEF.id, HTML);
  const s = ctx.session;
  let tab: ShopTab = FEATURED;   // Screen-lokaler Zustand
  const picked = new Map<string, string>();   // part → colour the buy button buys
  function title(): void { if (!el.hidden) $('m-title').textContent = t('screens.title.shop'); }
  const seasons = () => ctx.query?.itemSeasons?.() ?? [];

  function thumbHtml(item: CosmeticItem): string {
    const ball = ballById(item.id), color = colorOfItem(item.id);
    if (color) return `<span class="ic shop-swatch" style="background:${colorBackground(color)}"></span>`;
    if (ball) return `<img class="ic" width="64" height="64" alt="" src="${ballThumb(BALL_STYLES[ball.style])}">`;
    return `<canvas class="ic" width="64" height="64" data-thumb="${esc(item.id)}"></canvas>`;
  }
  /** One tile per part (#1061): the picked colour's thumb, name, price and buy button; owned colours stay as dimmed swatches. */
  function tileHtml(group: ShopGroup): string {
    const p = s.profile!, st = s.stats[p.id], owned = (i: CosmeticItem) => p.inventory.includes(i.id);
    const item = group.items.find(i => i.id === picked.get(group.part) && !owned(i)) ?? group.items.find(i => !owned(i))!;
    const b = shopButton(buyStatus(p, st, item.id, seasons(), ctx.catalog));
    const season = 'season' in item ? item.season : undefined;
    const swatches = group.items.length > 1 ? `<div class="shop-vars">${group.items.map(i => variantSwatchHtml({
      part: group.part, id: i.id, ...('tint' in i && i.tint ? { tint: i.tint } : {}), on: i === item, dim: owned(i), disabled: owned(i),
      label: owned(i) ? `${itemLabel(i.id)}, ${t('screens.shop.owned')}` : itemLabel(i.id),
    })).join('')}</div>` : '';
    return `<div class="shopitem">${thumbHtml(item)}<b>${esc(itemLabel(item.id))}</b><small>${t('screens.common.gold', { n: item.price })}</small>` +
      (season ? `<small class="shop-season">${esc(t(textKey(`screens.shop.season.${season}`)))}</small>` : '') + swatches +
      `<button data-buy="${esc(item.id)}"${b.disabled ? ' disabled' : ''}>${esc(b.label)}</button></div>`;
  }
  const tiles = (items: readonly CosmeticItem[]): ShopGroup[] => shopGroups(items, s.profile!.inventory);
  const section = (heading: string, groups: readonly ShopGroup[]): string =>
    groups.length ? `<h2 class="shop-sec">${esc(heading)}</h2>${groups.map(tileHtml).join('')}` : '';

  function render(): void {
    title();
    const p = s.profile; if (!p) { $('shop-grid').innerHTML = ''; return; }
    $('shop-gold').textContent = String(s.stats[p.id].gold);
    const cats = $('shop-cats');
    cats.innerHTML = [{ slot: FEATURED, ic: '⭐' }, ...CATEGORY_TABS].map(c => {
      const label = c.slot === FEATURED ? t('screens.shop.featured') : t(textKey(`screens.inv.cat.${c.slot}`));
      return `<button class="inv-cat${c.slot === tab ? ' on' : ''}" data-cat="${c.slot}" aria-pressed="${c.slot === tab}"><span class="ic">${c.ic}</span>${esc(label)}</button>`;
    }).join('');
    if (tab === FEATURED) {
      const f = featuredShop(seasons(), ctx.catalog);
      $('shop-grid').innerHTML = section(t('screens.shop.onSale'), tiles(f.onSale)) +
        (f.newest ? section(t('screens.shop.newIn', { version: f.newest.release }), tiles(f.newest.items)) : '');
    } else $('shop-grid').innerHTML = tiles(shopCategoryItems(tab, seasons(), ctx.catalog)).map(tileHtml).join('');
    paintThumbs();
  }
  function paintThumbs(): void {
    const p = s.profile; if (!p) return;
    const pal = paletteFor(ctx.query?.blobColor?.(0) ?? ''), dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    for (const cv of $('shop-grid').querySelectorAll<HTMLCanvasElement>('canvas[data-thumb]')) {
      cv.width = cv.height = Math.round(64 * dpr);
      const c = cv.getContext('2d'); if (c) drawItemThumb(c, cv.width, cv.dataset.thumb!, pal);
    }
  }
  $('shop-cats').addEventListener('click', e => {
    const next = tabOf(closestTarget(e, 'button[data-cat]')?.dataset.cat); if (!next) return;
    tab = next; render(); $('shop-grid').scrollTop = 0;
  });
  $('shop-grid').addEventListener('click', e => {
    const id = closestTarget(e, 'button[data-buy]')?.dataset.buy;
    if (id) { if (cosmeticById(id)) { ctx.actions.buyItem(id); render(); } return; }
    const sw = closestTarget(e, 'button.inv-sw')?.dataset;
    if (sw?.part && sw.id) { picked.set(sw.part, sw.id); render(); }
  });
  $('shop-back').addEventListener('click', () => { ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1'), true); });
  function open(next: ShopTab = FEATURED): void { tab = next; ctx.router.show('m-shop'); render(); $('shop-grid').scrollTop = 0; }
  applyI18n(el);
  return { el, def: SHOP_DEF, render, open };
}
