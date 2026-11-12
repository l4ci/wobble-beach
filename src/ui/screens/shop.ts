import { ballById } from '../../data/balls';
import { BALL_STYLES, ballThumb } from '../../render/ball-styles';
import type { SessionView, UiActions } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { $, closestTarget, esc, replay } from '../dom';
import { buyStatus, shopItems, type BuyStatus } from '../../profile/shop';
import { colorOfItem, cosmeticById } from '../../data/items';
import { colorLabel } from '../../data/colors';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t, textKey } from '../../i18n';

const HTML = `<div id="m-shop" class="cv" hidden>
      <div class="shopgold"><span data-i18n="screens.common.yourGold"></span><b id="shop-gold">0</b></div>
      <div class="shopgrid" id="shop-grid"></div>
      <div class="actions"><button id="shop-back" class="primary" data-i18n="screens.common.back"></button></div>
    </div>`;

export const SHOP_DEF: ScreenDef = { id: 'm-shop', group: 'menu', primary: 'shop-back' };

const PART_ICON: Record<string, string> = {
  plain: '🥚',
  spiky: '🌵',
  sunglasses: '🕶️',
  nerdglasses: '🤓',
  monocle: '🧐',
  divingmask: '🤿',
  heartglasses: '😍',
  starglasses: '🤩',
  glasses3d: '🎬',
  skigoggles: '🎿',
  roundeyes: '👀',
  cateyes: '🐈',
  buttoneyes: '🔘',
  sleepyeyes: '😴',
  cyclops: '🧿',
  cap: '🧢',
  headband: '🎀',
  napoleon: '🎩',
  crown: '👑',
  pirate: '🏴‍☠️',
  bikehelmet: '🚴',
  soldierhelmet: '🪖',
  wizard: '🧙',
  lei: '🌺',
  goldchain: '📿',
  piratebelt: '🏴‍☠️',
  tutu: '🩰',
  spacesuit: '🧑‍🚀',
  jumpsuit: '🕺',
  overalls: '👖',
  vampirecape: '🧛',
  swimring: '🛟',
  stripedswimsuit: '🩱',
  hawaiishirt: '👕',
  lifevest: '🦺',
  herocape: '🦸',
  leatherbelt: '🥋',
  shorthair: '💇',
  sidepart: '💇',
  curls: '👩‍🦱',
  mohawk: '🦚',
  longhair: '👩‍🦰',
  bun: '👩',
  pompadour: '🤵',
  walrus: '🦭',
  handlebar: '🥸',
  pencil: '🎬',
  chevron: '👨',
  fumanchu: '🧔',
  scarf: '🧣',
  bandana: '🏴',
  lipstick: '💄',
  biggrin: '😁',
  tongue: '😛',
  lollipop: '🍭',
  fangs: '🧛',
  whistle: '📯',
  bowtie: '🎀',
  goldmedal: '🥇',
};

/** Übersetzter Text zum Schlüssel, falls es ihn gibt (sonst der Rohwert: unbekannte Teile/Varianten zeigen ihre ID). */
function known(key: string, fallback: string): string { const v = t(textKey(key)); return v === key ? fallback : v; }
const partName = (part: string): string => known(`screens.item.${part}`, part);
export const variantName = (v: string): string => known(`screens.variant.${v}`, v);

/** Anzeigename eines Items ("Kappe", "Kappe (Rot)"). */
export function itemLabel(id: string): string {
  const ball = ballById(id);
  if (ball) return t(textKey(`ball.${ball.style}`));
  const color = colorOfItem(id);
  if (color) return colorLabel(color);
  const [part, variant] = id.split(':');
  const base = partName(part), v = variant ? variantName(variant) : null;
  return v ? `${base} (${v})` : base;
}

/** Button-Text und -Zustand je Kaufstatus. */
export function shopButton(s: BuyStatus): { label: string; disabled: boolean; level?: number } {
  if (s.kind === 'owned') return { label: t('screens.shop.owned'), disabled: true };
  if (s.kind === 'level') return { label: t('screens.inv.levelLocked', { n: s.level }), disabled: true, level: s.level };
  if (s.kind === 'short') return { label: t('screens.shop.short', { missing: s.missing }), disabled: true };
  return { label: t('screens.shop.buy'), disabled: false };
}

export interface ShopHandle extends ScreenHandle { open(): void }

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ShopPorts {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'buyItem'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
}

export function mountShop(root: HTMLElement, ctx: ShopPorts): ShopHandle {
  const el = insertCard(root, SHOP_DEF.id, HTML);
  const s = ctx.session;
  function title(): void { if (!el.hidden) $('m-title').textContent = t('screens.title.shop'); }
  function render(): void {
    title();
    const p = s.profile; if (!p) return;
    const st = s.stats[p.id];
    $('shop-gold').textContent = String(st.gold);
    $('shop-grid').innerHTML = shopItems().map(item => {
      const status = buyStatus(p, st, item.id), b = shopButton(status);
      const ball = ballById(item.id);
      const body = 'slot' in item ? item : null;
      const ic = ball ? `<img width="64" height="64" alt="" src="${ballThumb(BALL_STYLES[ball.style])}">` : PART_ICON[body!.part] ?? '❓';
      const tint = body?.tint ? ` style="background:${body.tint.fill};border-color:${body.tint.edge}"` : '';
      return `<div class="shopitem${status.kind === 'owned' ? ' owned' : ''}"><span class="ic"${tint}>${ic}</span><b>${esc(itemLabel(item.id))}</b><small>${t('screens.common.gold', { n: item.price })}</small>` +
        `<button data-buy="${esc(item.id)}"${b.disabled ? ' disabled' : ''}>${esc(b.label)}</button></div>`;
    }).join('');
  }
  $('shop-grid').addEventListener('click', e => {
    const id = closestTarget(e, 'button[data-buy]')?.dataset.buy;
    if (!id || !cosmeticById(id)) return;
    ctx.actions.buyItem(id); render();
  });
  $('shop-back').addEventListener('click', () => { ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1'), true); });
  function open(): void { ctx.router.show('m-shop'); render(); }
  applyI18n(el);
  return { el, def: SHOP_DEF, render, open };
}
