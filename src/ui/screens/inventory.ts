import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { ITEMS, type ItemSlot, type Tint } from '../../data/items';
import { paletteFor } from '../../data/colors';
import { equippedIn } from '../../profile/inventory';
import type { SkinRef } from '../../storage/types';
import { drawItemThumb } from '../../render/skins/thumbnail';
import { $, esc, replay } from '../dom';
import { insertCard, type ScreenHandle } from './types';

const HTML = `<div id="m-inventory" class="cv" hidden>
      <div class="shopgold"><span>Dein Gold</span><b id="inv-gold">0</b></div>
      <div class="inv-body">
        <div class="inv-cats" id="inv-cats"></div>
        <div class="inv-grid" id="inv-grid"></div>
      </div>
      <div class="actions"><span class="inv-note">Wird sofort gespeichert</span><button id="inv-back" class="primary">← Zurück</button></div>
    </div>`;

export const INVENTORY_DEF: ScreenDef = { id: 'm-inventory', group: 'menu', primary: 'inv-back' };

const SLOTS: readonly { slot: ItemSlot; label: string; ic: string }[] = [
  { slot: 'headShape', label: 'Kopfform', ic: '🥚' },
  { slot: 'head-top', label: 'Kopf', ic: '🧢' },
  { slot: 'eye-line', label: 'Augen', ic: '🕶️' },
  { slot: 'waist', label: 'Hüfte', ic: '🌺' },
];

const PART_LABEL: Record<string, string> = { bumps: 'Noppen', plain: 'Glatt', sunglasses: 'Sonnenbrille', cap: 'Kappe', headband: 'Stirnband', lei: 'Blumenkette' };
/** Farbe des Basis-Punkts: die Standardfarbe, die das Teil ohne Variante zeichnet. */
const BASE_DOT: Record<string, string> = { sunglasses: '#1b1b22', cap: '#2f8cff', headband: '#ff3b6b', lei: '#ff9f43' };

export interface Swatch { id: string; tint?: Tint; owned: boolean; on: boolean; price: number }
/** Eine Kachel = ein Teil (nicht ein Item); `id` ist das Basis-Item, `swatches` die Farbpunkte (Basis zuerst, leer ohne Varianten). */
export interface Tile { part: string; slot: ItemSlot; id: string; name: string; owned: boolean; worn: boolean; price: number; swatches: Swatch[] }
export type TapTarget = { kind: 'equip'; id: string } | { kind: 'unequip'; slot: ItemSlot } | { kind: 'locked'; id: string; price: number };

/** Kacheln eines Slots in `ITEMS`-Reihenfolge. Besessen = irgendein Item des Teils im Inventar; „an“ = ein Item des Teils getragen. */
export function tilesFor(slot: ItemSlot, p: { skin: SkinRef; inventory: readonly string[] }): Tile[] {
  const worn = equippedIn(p.skin, slot);
  const parts = [...new Set(ITEMS.filter(i => i.slot === slot).map(i => i.part))];
  return parts.map(part => {
    const items = ITEMS.filter(i => i.slot === slot && i.part === part), base = items[0];
    const swatches = items.length > 1
      ? items.map((i): Swatch => ({ id: i.id, tint: i.tint, owned: p.inventory.includes(i.id), on: i.id === worn, price: i.price }))
      : [];
    return {
      part, slot, id: base.id, name: PART_LABEL[part] ?? part, price: base.price, swatches,
      owned: items.some(i => p.inventory.includes(i.id)), worn: items.some(i => i.id === worn),
    };
  });
}

/** Was ein Tipp auf Kachel (oder ihren Punkt) bewirkt. */
export function tapTarget(t: Tile, s?: Swatch): TapTarget {
  if (s) return s.owned ? { kind: 'equip', id: s.id } : { kind: 'locked', id: s.id, price: s.price };
  if (!t.owned) return { kind: 'locked', id: t.id, price: t.price };
  if (t.worn) return t.slot === 'headShape' ? { kind: 'equip', id: t.id } : { kind: 'unequip', slot: t.slot };
  return { kind: 'equip', id: t.swatches.find(x => x.owned)?.id ?? t.id };   // Basis steht in der Liste vorn, sonst die erste besessene Variante
}

export interface InventoryHandle extends ScreenHandle { show(): void }

/** Umkleide: Kategorien und Kachel-Raster; Anziehen wirkt sofort an der Menü-Figur und wird sofort gespeichert. */
export function mountInventory(root: HTMLElement, ctx: UiContext): InventoryHandle {
  const el = insertCard(root, INVENTORY_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  let cat: ItemSlot = 'head-top';   // Screen-lokaler Zustand (D28)

  function tileHtml(t: Tile): string {
    const dots = t.swatches.map(w => {
      const bg = w.tint?.fill ?? BASE_DOT[t.part] ?? '#ccc', edge = w.tint?.edge ?? '#143f85';
      return `<button class="inv-sw${w.on ? ' on' : ''}${w.owned ? '' : ' dim'}" data-part="${esc(t.part)}" data-id="${esc(w.id)}" style="background:${bg};border-color:${edge}" aria-label="${esc(t.name)} ${esc(w.id.split(':')[1] ?? 'Standard')}"></button>`;
    }).join('');
    const thumb = t.swatches.find(w => w.on)?.id ?? t.id;
    return `<div class="inv-tile${t.worn ? ' on' : ''}${t.owned ? '' : ' locked'}">` +
      `<button class="inv-main" data-part="${esc(t.part)}"><canvas width="64" height="64" data-thumb="${esc(thumb)}"></canvas>` +
      `<b>${esc(t.name)}</b>${t.owned ? '' : `<span class="inv-lock">🔒 ${t.price}</span>`}</button>` +
      (dots ? `<div class="inv-dots">${dots}</div>` : '') + `</div>`;
  }
  function render(): void {
    const p = s.profile; if (!p) return;
    $('inv-gold').textContent = String(s.stats[p.id]?.gold ?? 0);
    $('inv-cats').innerHTML = SLOTS.map(c => `<button class="inv-cat${c.slot === cat ? ' on' : ''}" data-cat="${c.slot}"><span class="ic">${c.ic}</span>${c.label}</button>`).join('');
    const none = cat === 'headShape' ? '' :
      `<div class="inv-tile${equippedIn(p.skin, cat) === null ? ' on' : ''}"><button class="inv-main" data-none="${cat}"><span class="inv-x">∅</span><b>Keins</b></button></div>`;
    $('inv-grid').innerHTML = none + tilesFor(cat, p).map(tileHtml).join('');
    const pal = paletteFor(ctx.query.blobColor(0)), dpr = Math.min(2, devicePixelRatio || 1);
    for (const cv of $('inv-grid').querySelectorAll<HTMLCanvasElement>('canvas[data-thumb]')) {
      cv.width = cv.height = Math.round(64 * dpr); cv.style.width = cv.style.height = '64px';
      const c = cv.getContext('2d'); if (c) drawItemThumb(c, cv.width, cv.dataset.thumb!, pal);
    }
  }
  function show(): void {
    cat = 'head-top'; render(); ctx.router.show('m-inventory'); $('m-title').textContent = 'Umkleide'; a.focusMenuFigure(true);
  }
  $('inv-cats').addEventListener('click', e => {
    const c = (e.target as HTMLElement).closest<HTMLElement>('button[data-cat]'); if (!c) return;
    cat = c.dataset.cat as ItemSlot; render();
  });
  $('inv-grid').addEventListener('click', e => {
    const p = s.profile, b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!p || !b) return;
    if (b.dataset.none) ctx.profileActions.unequip(b.dataset.none as ItemSlot);
    else {
      const tile = tilesFor(cat, p).find(t => t.part === b.dataset.part); if (!tile) return;
      const t = tapTarget(tile, b.dataset.id ? tile.swatches.find(w => w.id === b.dataset.id) : undefined);
      if (t.kind === 'equip') ctx.profileActions.equip(t.id);
      else if (t.kind === 'unequip') ctx.profileActions.unequip(t.slot);
    }
    render();
  });
  $('inv-back').addEventListener('click', () => { a.focusMenuFigure(false); ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); });
  return { el, def: INVENTORY_DEF, render, show };
}
