import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { $, esc, replay } from '../dom';
import { buyStatus, shopItems, type BuyStatus } from '../../profile/shop';
import { itemById } from '../../data/items';
import { insertCard, type ScreenHandle } from './types';

const HTML = `<div id="m-shop" class="cv" hidden>
      <div class="shopgold"><span>Dein Gold</span><b id="shop-gold">0</b></div>
      <div class="shopgrid" id="shop-grid"></div>
      <div class="actions"><button id="shop-back" class="primary">Zurück</button></div>
    </div>`;

export const SHOP_DEF: ScreenDef = { id: 'm-shop', group: 'menu', primary: 'shop-back' };

const PART_NAME: Record<string, { name: string; ic: string }> = {
  plain: { name: 'Glatzkopf', ic: '🥚' },
  sunglasses: { name: 'Sonnenbrille', ic: '🕶️' },
  cap: { name: 'Kappe', ic: '🧢' },
  headband: { name: 'Stirnband', ic: '🎀' },
  napoleon: { name: 'Zweispitz', ic: '🎩' },
  crown: { name: 'Krone', ic: '👑' },
  pirate: { name: 'Piratenhut', ic: '🏴‍☠️' },
  bikehelmet: { name: 'Fahrradhelm', ic: '🚴' },
  soldierhelmet: { name: 'Soldatenhelm', ic: '🪖' },
  wizard: { name: 'Zauberhut', ic: '🧙' },
  lei: { name: 'Blumenkette', ic: '🌺' },
  piratebelt: { name: 'Piratengürtel', ic: '🏴‍☠️' },
  leatherbelt: { name: 'Ledergürtel', ic: '🥋' },
  shorthair: { name: 'Kurzhaar', ic: '💇' },
  sidepart: { name: 'Seitenscheitel', ic: '💇' },
  curls: { name: 'Locken', ic: '👩‍🦱' },
  mohawk: { name: 'Irokese', ic: '🦚' },
  longhair: { name: 'Langhaar', ic: '👩‍🦰' },
  bun: { name: 'Dutt', ic: '👩' },
  walrus: { name: 'Walrossbart', ic: '🦭' },
  handlebar: { name: 'Zwirbelbart', ic: '🥸' },
  pencil: { name: 'Menjoubärtchen', ic: '🎬' },
  chevron: { name: 'Oberlippenbart', ic: '👨' },
  fumanchu: { name: 'Fu-Manchu', ic: '🧔' },
};
const VARIANT_NAME: Record<string, string> = { rot: 'Rot', gelb: 'Gelb', lila: 'Lila', weiß: 'Weiß', rosa: 'Rosa', blau: 'Blau', grau: 'Grau', braun: 'Braun', schwarz: 'Schwarz', blond: 'Blond' };

/** Anzeigename eines Items ("Kappe", "Kappe (Rot)"). */
export function itemLabel(id: string): string {
  const [part, variant] = id.split(':');
  const base = PART_NAME[part]?.name ?? part;
  return variant ? `${base} (${VARIANT_NAME[variant] ?? variant})` : base;
}

/** Button-Text und -Zustand je Kaufstatus. */
export function shopButton(s: BuyStatus): { label: string; disabled: boolean } {
  if (s.kind === 'owned') return { label: 'Im Besitz', disabled: true };
  if (s.kind === 'short') return { label: `Noch ${s.missing} Gold`, disabled: true };
  return { label: 'Kaufen', disabled: false };
}

export interface ShopHandle extends ScreenHandle { open(): void }

export function mountShop(root: HTMLElement, ctx: UiContext): ShopHandle {
  const el = insertCard(root, SHOP_DEF.id, HTML);
  const s = ctx.session;
  function render(): void {
    const p = s.profile; if (!p) return;
    const st = s.stats[p.id];
    $('shop-gold').textContent = String(st.gold);
    $('shop-grid').innerHTML = shopItems().map(item => {
      const status = buyStatus(p, st, item.id), b = shopButton(status);
      const ic = PART_NAME[item.part]?.ic ?? '❓';
      const tint = item.tint ? ` style="background:${item.tint.fill};border-color:${item.tint.edge}"` : '';
      return `<div class="shopitem${status.kind === 'owned' ? ' owned' : ''}"><span class="ic"${tint}>${ic}</span><b>${esc(itemLabel(item.id))}</b><small>${item.price} Gold</small>` +
        `<button data-buy="${esc(item.id)}"${b.disabled ? ' disabled' : ''}>${esc(b.label)}</button></div>`;
    }).join('');
  }
  $('shop-grid').addEventListener('click', e => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('button[data-buy]')?.dataset.buy;
    if (!id || !itemById(id)) return;
    ctx.actions.buyItem(id); render();
  });
  $('shop-back').addEventListener('click', () => { ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); });
  function open(): void { ctx.router.show('m-shop'); $('m-title').textContent = 'Shop'; render(); }
  return { el, def: SHOP_DEF, render, open };
}
