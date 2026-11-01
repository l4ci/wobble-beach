import type { Device } from '../../storage/types';
import type { UiContext } from '../context';
import { COLORS } from '../../data/colors';
import { COUNTRIES } from '../../data/countries';
import { esc } from '../dom';
import { chips, mkChip, type ChipOption } from './chips';

const COLORS_BY_KEY: Record<string, readonly [string, string]> = COLORS;
export function flagOf(code: string): string { const c = COUNTRIES.find(x => x[0] === code); return c ? c[1].split(' ')[0] : '🏳️'; }

export interface SlotOpts<C extends string> {
  label: string; profile?: { name: string; color: string; country: string } | null; color: C; name: string;
  colors: ChipOption<C>[]; profiles?: { id: string; name: string }[]; devOpts?: ChipOption<Device>[]; device?: Device;
  onEdit?: (() => void) | null; onDetach: () => void; onName: (v: string) => void; onRnd: () => void;
  onColor: (v: C) => void; onAttach: (v: string) => void; onDevice: (v: Device) => void; onRemove?: (() => void) | null;
}

// Spieler-Slot (Lokal Coop & Turnier): Profil ODER Name + Farbe, darunter das Eingabegerät
export function renderSlot<C extends string>(_ctx: UiContext, o: SlotOpts<C>): HTMLElement {
  const el = document.createElement('div'); el.className = 'slot';
  el.innerHTML = `<div class="sh">${esc(o.label)}</div>`;
  if (o.profile) {
    const p = o.profile;
    const col = COLORS_BY_KEY[o.color] ? o.color : p.color;   // tatsächliche Spielfarbe (kann bei Farbkollision abweichen)
    el.insertAdjacentHTML('beforeend', `<div class="pfchip"><i class="dot" style="background:${COLORS_BY_KEY[col][0]}"></i>👤 ${esc(p.name)} ${flagOf(p.country)}</div>`);
    const acts = document.createElement('div'); acts.className = 'chips';
    if (o.onEdit) acts.appendChild(mkChip('Bearbeiten', o.onEdit));
    acts.appendChild(mkChip('Profil lösen', o.onDetach, 'Ohne Profil spielen – keine Statistik'));
    el.appendChild(acts);
  } else {
    const nr = document.createElement('div'); nr.className = 'prow';
    const inp = document.createElement('input'); inp.value = o.name; inp.maxLength = 18; inp.placeholder = 'Name'; inp.spellcheck = false;
    inp.addEventListener('input', () => o.onName(inp.value.trim()));
    inp.addEventListener('blur', () => { if (!inp.value.trim()) inp.value = o.name; });
    nr.append(inp, mkChip('🎲', o.onRnd, 'Zufallsname'));
    el.appendChild(nr);
    const sw = document.createElement('div'); sw.className = 'chips sw'; chips(sw, o.colors, o.color, o.onColor); el.appendChild(sw);
    if (o.profiles && o.profiles.length) {
      el.insertAdjacentHTML('beforeend', '<div class="sl">Profil anheften</div>');
      const pk = document.createElement('div'); pk.className = 'chips'; chips(pk, o.profiles.map(q => ({ value: q.id, label: '👤 ' + q.name })), null, o.onAttach); el.appendChild(pk);
    }
  }
  if (o.devOpts && o.devOpts.length > 1) {
    el.insertAdjacentHTML('beforeend', '<div class="sl">Eingabe</div>');
    const dv = document.createElement('div'); dv.className = 'chips'; chips(dv, o.devOpts, o.device, o.onDevice); el.appendChild(dv);
  }
  if (o.onRemove) el.appendChild(mkChip('✕ Entfernen', o.onRemove));
  if (o.onRemove) (el.lastChild as HTMLElement).classList.add('rm');
  return el;
}
