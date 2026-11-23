import type { Device } from '../../config/types';
import { COLORS } from '../../data/colors';
import { countryFlag } from '../../data/countries';
import { esc } from '../dom';
import { chips, mkChip, type ChipOption } from './chips';
import { t } from '../../i18n';
import { icon } from './icon';
import { registry as marks } from '../../render/icons/mark-registry';

const COLORS_BY_KEY: Record<string, readonly [string, string]> = COLORS;
export function flagOf(code: string): string { return countryFlag(code); }

export interface SlotOpts<C extends string> {
  label: string; profile?: { name: string; color: string; country: string } | null; color: C; name: string;
  colors: ChipOption<C>[]; profiles?: { id: string; name: string }[]; devOpts?: ChipOption<Device>[]; device?: Device;
  onEdit?: (() => void) | null; onDetach: () => void; onName: (v: string) => void; onRnd: () => void;
  onColor: (v: C) => void; onAttach: (v: string) => void; onDevice: (v: Device) => void; onRemove?: (() => void) | null;
  renderDevices?: (el: HTMLElement) => void;
}

/** The random-name button: the dice is decoration, the name comes from the translated label (#883). */
function diceChip(onRnd: () => void): HTMLButtonElement {
  const label = t('screens.common.randomName');
  const b = mkChip('', onRnd, label);
  const dice = document.createElement('span'); dice.className = 'ic'; dice.setAttribute('aria-hidden', 'true'); dice.innerHTML = icon('mark:dice', marks);
  b.append(dice); b.setAttribute('aria-label', label);
  return b;
}

// Spieler-Slot (Lokal Coop & Turnier): Profil ODER Name + Farbe, darunter das Eingabegerät
export function renderSlot<C extends string>(o: SlotOpts<C>): HTMLElement {
  const el = document.createElement('div'); el.className = 'slot';
  el.innerHTML = `<div class="sh">${esc(o.label)}</div>`;
  if (o.profile) {
    const p = o.profile;
    const col = COLORS_BY_KEY[o.color] ? o.color : p.color;   // tatsächliche Spielfarbe (kann bei Farbkollision abweichen)
    el.insertAdjacentHTML('beforeend', `<div class="pfchip"><i class="dot" style="background:${COLORS_BY_KEY[col][0]}"></i><span class="ic" aria-hidden="true">${icon('mark:person', marks)}</span>${esc(p.name)} ${flagOf(p.country)}</div>`);
    const acts = document.createElement('div'); acts.className = 'chips';
    if (o.onEdit) acts.appendChild(mkChip(t('screens.slot.edit'), o.onEdit));
    acts.appendChild(mkChip(t('screens.slot.detach'), o.onDetach, t('screens.slot.detachTip')));
    el.appendChild(acts);
  } else {
    const nr = document.createElement('div'); nr.className = 'prow';
    const inp = document.createElement('input'); inp.value = o.name; inp.maxLength = 18; inp.placeholder = t('screens.common.name'); inp.spellcheck = false;
    inp.addEventListener('input', () => o.onName(inp.value.trim()));
    inp.addEventListener('blur', () => { if (!inp.value.trim()) inp.value = o.name; });
    nr.append(inp, diceChip(o.onRnd));
    el.appendChild(nr);
    const sw = document.createElement('div'); sw.className = 'chips sw'; chips(sw, o.colors, o.color, o.onColor); el.appendChild(sw);
    if (o.profiles && o.profiles.length) {
      el.insertAdjacentHTML('beforeend', `<div class="sl">${t('screens.slot.attach')}</div>`);
      const pk = document.createElement('div'); pk.className = 'chips'; chips(pk, o.profiles.map(q => ({ value: q.id, label: q.name, icon: { id: 'mark:person' as const, registry: marks } })), null, o.onAttach); el.appendChild(pk);
    }
  }
  if (o.devOpts && o.devOpts.length > 1) {
    el.insertAdjacentHTML('beforeend', `<div class="sl">${t('screens.common.input')}</div>`);
    const dv = document.createElement('div'); dv.className = 'chips';
    if (o.renderDevices) o.renderDevices(dv); else chips(dv, o.devOpts, o.device, o.onDevice);
    el.appendChild(dv);
  }
  if (o.onRemove) el.appendChild(mkChip(t('screens.slot.remove'), o.onRemove));
  if (o.onRemove) (el.lastChild as HTMLElement).classList.add('rm');
  return el;
}
