import { PLAYER_NAME_MAX } from '@wobble/shared/protocol';
import type { Device } from '../../config/types';
import { COLORS } from '../../data/colors';
import { countryName, flagCode } from '../../data/countries';
import { registry as marks } from '../../render/icons/mark-registry';
import { esc } from '../dom';
import { chips, mkChip, renderChipLabel, type ChipOption } from './chips';
import { flagIcon, personIcon } from './participant-mark';
import { t } from '../../i18n';

const COLORS_BY_KEY: Record<string, readonly [string, string]> = COLORS;

/** The profile's country as a drawn flag; the chip names no country in text, so the flag carries it (#1107). */
export function flagOf(code: string): string { const flag = flagCode(code); return flagIcon(flag, countryName(flag)); }

/** Chip label for a profile: the drawn person mark plus the literal name. */
export const personOption = <T,>(value: T, name: string): ChipOption<T> => ({ value, label: name, icon: { id: 'mark:person', registry: marks } });

export interface SlotOpts<C extends string> {
  label: string; profile?: { name: string; color: string; country: string } | null; color: C; name: string;
  colors: ChipOption<C>[]; profiles?: { id: string; name: string }[]; devOpts?: ChipOption<Device>[]; device?: Device;
  onEdit?: (() => void) | null; onDetach: () => void; onName: (v: string) => void; onRnd: () => void;
  onColor: (v: C) => void; onAttach: (v: string) => void; onDevice: (v: Device) => void; onRemove?: (() => void) | null;
  renderDevices?: (el: HTMLElement) => void;
}

/** The random-name button: the drawn dice is decoration, the name comes from the translated label (#883). */
function diceChip(onRnd: () => void): HTMLButtonElement {
  const label = t('screens.common.randomName');
  const b = mkChip('', onRnd, label);
  renderChipLabel(b, { label: '', icon: { id: 'mark:dice', registry: marks } });
  b.setAttribute('aria-label', label);
  return b;
}

// Player slot (local coop & tournament): profile OR name + colour, below it the input device
export function renderSlot<C extends string>(o: SlotOpts<C>): HTMLElement {
  const el = document.createElement('div'); el.className = 'slot';
  el.innerHTML = `<div class="sh">${esc(o.label)}</div>`;
  if (o.profile) {
    const p = o.profile;
    const col = COLORS_BY_KEY[o.color] ? o.color : p.color;   // actual play colour (may differ on a colour clash)
    el.insertAdjacentHTML('beforeend', `<div class="pfchip"><i class="dot" style="background:${COLORS_BY_KEY[col][0]}"></i>${personIcon()} ${esc(p.name)} ${flagOf(p.country)}</div>`);
    const acts = document.createElement('div'); acts.className = 'chips';
    if (o.onEdit) acts.appendChild(mkChip(t('screens.slot.edit'), o.onEdit));
    acts.appendChild(mkChip(t('screens.slot.detach'), o.onDetach, t('screens.slot.detachTip')));
    el.appendChild(acts);
  } else {
    const nr = document.createElement('div'); nr.className = 'prow';
    const inp = document.createElement('input'); inp.value = o.name; inp.maxLength = PLAYER_NAME_MAX; inp.placeholder = t('screens.common.name'); inp.spellcheck = false;
    let kept = o.name;   // the last non-empty name, which the session keeps and the match uses
    inp.addEventListener('input', () => { const v = inp.value.trim(); if (v) kept = v; o.onName(v); });
    inp.addEventListener('blur', () => { if (!inp.value.trim()) inp.value = kept; });
    nr.append(inp, diceChip(o.onRnd));
    el.appendChild(nr);
    const sw = document.createElement('div'); sw.className = 'chips sw'; chips(sw, o.colors, o.color, o.onColor); el.appendChild(sw);
    if (o.profiles && o.profiles.length) {
      el.insertAdjacentHTML('beforeend', `<div class="sl">${t('screens.slot.attach')}</div>`);
      const pk = document.createElement('div'); pk.className = 'chips'; chips(pk, o.profiles.map(q => personOption(q.id, q.name)), null, o.onAttach); el.appendChild(pk);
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
