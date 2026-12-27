// Scrolling category chip row (#1121, shared with the wardrobe in #1122). A tablist of icon chips that scrolls sideways; the edge fade
// comes from scroll-fade (`.chip-row` is one of its areas). The caller owns the state: it renders the chips for the active id and
// reacts to `onSelect`. Markup is a string so screens render it with the rest of their HTML.
import { esc } from '../dom';
import { icon } from './icon';
import { registry as cosmetics } from '../../render/icons/cosmetic-registry';
import { registry as achievements } from '../../render/icons/achievement-registry';
const drawings = { ...cosmetics, ...achievements };
export type ChipIconId = keyof typeof drawings;

/** `art`: ready markup of a picture that replaces the icon, for example the worn item of a wardrobe category (#2934). */
export interface ChipSpec { id: string; label: string; icon: ChipIconId | ''; art?: string }

/**
 * Index of the chip a key moves to, or -1 when the key is not a row key. Home and End jump. In a row left and right wrap; in a column
 * (#2934) up and down stop at the ends, and every other arrow is left to the menu keyboard, which leaves the column.
 */
export function chipKeyTarget(count: number, index: number, key: string, column = false): number {
  if (count <= 0) return -1;
  if (column && key.startsWith('Arrow')) return key === 'ArrowUp' ? index - 1 : key === 'ArrowDown' && index + 1 < count ? index + 1 : -1;
  if (key === 'ArrowRight') return (index + 1) % count;
  if (key === 'ArrowLeft') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return -1;
}

/** DOM id of a chip; a tabpanel names itself by its active chip with `aria-labelledby`. */
export const chipId = (panel: string, id: string): string => `${panel}-chip-${id}`;

/** The chip buttons. Only the active chip is in the Tab cycle; the arrow keys move between chips. */
export function chipRowHtml(chips: readonly ChipSpec[], active: string, controls?: string, idPrefix = controls ?? 'chip-row'): string {
  return chips.map(c => {
    const on = c.id === active;
    return `<button type="button" class="chip${on ? ' on' : ''}" role="tab" id="${esc(chipId(idPrefix, c.id))}" data-chip="${esc(c.id)}" aria-selected="${on}" tabindex="${on ? 0 : -1}"` +
      `${controls ? ` aria-controls="${esc(controls)}"` : ''}><span class="ci" aria-hidden="true">${c.art ?? (c.icon ? icon(c.icon, drawings) : '')}</span>${esc(c.label)}</button>`;
  }).join('');
}

/** The markup each row last drew, without its selection: the same chips move only the selection. */
const drawn = new WeakMap<HTMLElement, string>();

/**
 * Draws the chips into `row` (markup as `chipRowHtml`). When only the selection changed, the chip nodes stay and only their state
 * moves (#1945): a tap re-renders the row while the chip is pressed, and WebKit (also Chrome on iOS) can leave a replaced
 * pressed node unpainted.
 */
export function renderChipRow(row: HTMLElement, chips: readonly ChipSpec[], active: string, controls?: string, idPrefix = controls ?? 'chip-row'): void {
  const key = chipRowHtml(chips, '', controls, idPrefix), present = [...row.querySelectorAll<HTMLElement>('[data-chip]')];
  // Anything else (other chips, new labels, a row emptied by another write) draws the row afresh.
  if (drawn.get(row) !== key || present.length !== chips.length) {
    row.innerHTML = chipRowHtml(chips, active, controls, idPrefix);
    drawn.set(row, key);
    return;
  }
  for (const chip of present) {
    const on = chip.dataset.chip === active;
    chip.classList.toggle('on', on);
    chip.setAttribute('aria-selected', String(on));
    chip.tabIndex = on ? 0 : -1;
  }
}

/** Scrolls the row so the selected chip is fully visible, with room for the fade. Moves only the row, never the page. */
export function revealActiveChip(row: HTMLElement): void {
  const chip = row.querySelector<HTMLElement>('[data-chip][aria-selected="true"]');
  if (!chip) return;
  const room = 28, left = chip.offsetLeft - room, right = chip.offsetLeft + chip.offsetWidth + room - row.clientWidth;
  if (left < row.scrollLeft) row.scrollLeft = Math.max(0, left);
  else if (right > row.scrollLeft) row.scrollLeft = right;
}

/**
 * Wires a chip row: a click selects the chip and scrolls it fully into view, the arrow keys, Home and End select the neighbour and move focus to it.
 * A row with `aria-orientation="vertical"` is a column.
 * `onSelect` should re-render the row (`chipRowHtml`); focus then lands on the re-rendered chip. Call once per row element.
 */
export function bindChipRow(row: HTMLElement, onSelect: (id: string) => void): void {
  row.setAttribute('role', 'tablist');
  const ids = () => [...row.querySelectorAll<HTMLElement>('[data-chip]')].map(b => b.dataset.chip!);
  row.addEventListener('click', e => {
    const id = (e.target as Element | null)?.closest?.<HTMLElement>('[data-chip]')?.dataset.chip;
    if (!id) return;
    onSelect(id);
    // A tap can land on a chip half under the fade, and a scripted click() on one that is off screen (#1377).
    revealActiveChip(row);
  });
  row.addEventListener('keydown', e => {
    const list = ids(), from = list.indexOf((e.target as Element | null)?.closest?.<HTMLElement>('[data-chip]')?.dataset.chip ?? '');
    const to = from < 0 ? -1 : chipKeyTarget(list.length, from, (e as KeyboardEvent).key, row.getAttribute('aria-orientation') === 'vertical');
    if (to < 0) return;
    e.preventDefault();
    e.stopPropagation();   // the menu keyboard would move the focus a second time (#2934)
    onSelect(list[to]!);
    row.querySelector<HTMLElement>(`[data-chip="${CSS.escape(list[to]!)}"]`)?.focus();
    revealActiveChip(row);
  });
}
