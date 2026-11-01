import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { ITEMS, itemById, type Item, type ItemSlot } from '../../data/items';
import { equippedIn } from '../../profile/inventory';
import { $, esc, replay } from '../dom';
import { insertCard, type ScreenHandle } from './types';

const HTML = `<div id="m-inventory" class="cv" hidden>
      <div id="inv-slots"></div>
      <div class="actions"><button id="inv-back" class="primary">Zurück</button></div>
    </div>`;

export const INVENTORY_DEF: ScreenDef = { id: 'm-inventory', group: 'menu', primary: 'inv-back' };

const SLOTS: readonly { slot: ItemSlot; label: string }[] = [
  { slot: 'headShape', label: 'Kopfform' },
  { slot: 'head-top', label: 'Kopf' },
  { slot: 'eye-line', label: 'Augen' },
  { slot: 'waist', label: 'Hüfte' },
];

const PART_LABEL: Record<string, string> = { bumps: 'Noppen', plain: 'Glatt', sunglasses: 'Sonnenbrille', cap: 'Kappe', headband: 'Stirnband', lei: 'Blumenkette' };

function itemLabel(it: Item): string {
  const base = PART_LABEL[it.part] ?? it.part, v = it.id.split(':')[1];
  return v ? `${base} · ${v[0].toUpperCase()}${v.slice(1)}` : base;
}

export interface InventoryHandle extends ScreenHandle { show(): void }

/** Inventar: vier Slot-Zeilen mit den besessenen Items; ein Klick rüstet aus oder leert den Slot. */
export function mountInventory(root: HTMLElement, ctx: UiContext): InventoryHandle {
  const el = insertCard(root, INVENTORY_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;

  function render(): void {
    const p = s.profile; if (!p) return;
    $('inv-slots').innerHTML = SLOTS.map(({ slot, label }) => {
      const worn = equippedIn(p.skin, slot);
      const owned = ITEMS.filter(it => it.slot === slot && p.inventory.includes(it.id));
      const none = slot === 'headShape' ? '' : `<button class="chip${worn === null ? ' on' : ''}" data-slot="${slot}">Keins</button>`;
      const chips = owned.map(it => `<button class="chip${worn === it.id ? ' on' : ''}" data-item="${esc(it.id)}">${esc(itemLabel(it))}</button>`).join('');
      return `<div class="row"><span class="rl">${label}</span><span class="chips">${none}${chips}</span></div>`;
    }).join('');
  }
  function show(): void {
    render(); ctx.router.show('m-inventory'); $('m-title').textContent = 'Umkleide'; a.focusMenuFigure(true);
  }
  $('inv-slots').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button.chip'); if (!b) return;
    if (b.dataset.item && itemById(b.dataset.item)) ctx.profileActions.equip(b.dataset.item);
    else if (b.dataset.slot) ctx.profileActions.unequip(b.dataset.slot as ItemSlot);
    render();
  });
  $('inv-back').addEventListener('click', () => { a.focusMenuFigure(false); ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); });
  return { el, def: INVENTORY_DEF, render, show };
}
