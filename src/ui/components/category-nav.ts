// Category buttons (#2934): the chip row's tab list with the icon, or the worn item, over the name. One component for both forms of the
// wardrobe: a row that scrolls sideways, or a column that scrolls down (`aria-orientation="vertical"`, which styles and keys read, too).
import { bindChipRow, renderChipRow, type ChipSpec } from './chip-row';

/** Draws the buttons into `nav`, as `renderChipRow`. A spec with `art` shows that picture in place of the icon. */
export function renderCategoryNav(nav: HTMLElement, categories: readonly ChipSpec[], active: string, controls: string, column = false): void {
  nav.classList.add('cat-nav');
  nav.setAttribute('aria-orientation', column ? 'vertical' : 'horizontal');
  renderChipRow(nav, categories, active, controls);
}

/** Puts the chosen button in the middle of the strip, so the buttons before and after it show. Moves only the strip. */
export function centreCategory(nav: HTMLElement): void {
  const on = nav.querySelector<HTMLElement>('[data-chip][aria-selected="true"]');
  if (!on) return;
  nav.scrollLeft = on.offsetLeft + on.offsetWidth / 2 - nav.clientWidth / 2;
  nav.scrollTop = on.offsetTop + on.offsetHeight / 2 - nav.clientHeight / 2;
}

/** The smallest button of a column, the gap below it and the room above and below all buttons, in px (category-nav.css). */
const LEAST = 44, GAP = 4, ABOVE = 3, BELOW = 8;
/** Button height for a column too low for all its buttons: as many whole ones as fit and half of the next, so the cut one tells that more follow.
 * A column that holds all of them starts from the smallest, and the styles let the buttons share the rest. */
export const cutButtonHeight = (height: number, count: number): number => {
  const room = height - ABOVE;
  if (count * (LEAST + GAP) - GAP + BELOW <= room) return LEAST;
  const whole = Math.max(1, Math.floor((room - LEAST / 2) / (LEAST + GAP)));
  return Math.max(LEAST, (room - whole * GAP) / (whole + .5));
};

/** Wires the buttons as `bindChipRow`; the wheel moves a strip that scrolls sideways. Call once per element; the result stops the size watch. */
export function bindCategoryNav(nav: HTMLElement, onSelect: (id: string) => void): () => void {
  bindChipRow(nav, onSelect);
  nav.addEventListener('wheel', e => {
    if (nav.scrollWidth <= nav.clientWidth + 1 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    nav.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
  const sizes = new ResizeObserver(() => { nav.style.setProperty('--cat-cut', `${cutButtonHeight(nav.clientHeight, nav.querySelectorAll('[data-chip]').length)}px`); centreCategory(nav); });
  sizes.observe(nav);
  return () => sizes.disconnect?.();
}
