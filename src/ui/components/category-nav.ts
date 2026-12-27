// Category buttons (#2934): the chip row's tab list with the icon, or the worn item, over the name. The strip decides its direction in
// CSS (`.cat-nav`), and everything here works on both axes, so a row and a column are the same component.
import { bindChipRow, renderChipRow, type ChipSpec } from './chip-row';

/** Draws the buttons into `nav`, as `renderChipRow`. A spec with `art` shows that picture in place of the icon. */
export function renderCategoryNav(nav: HTMLElement, categories: readonly ChipSpec[], active: string, controls: string): void {
  nav.classList.add('cat-nav');
  renderChipRow(nav, categories, active, controls);
}

/** Puts the chosen button in the middle of the strip, so the buttons before and after it show. Moves only the strip. */
export function centreCategory(nav: HTMLElement): void {
  const on = nav.querySelector<HTMLElement>('[data-chip][aria-selected="true"]');
  if (!on) return;
  nav.scrollLeft = on.offsetLeft + on.offsetWidth / 2 - nav.clientWidth / 2;
  nav.scrollTop = on.offsetTop + on.offsetHeight / 2 - nav.clientHeight / 2;
}

/** Wires the buttons as `bindChipRow`; the wheel moves a strip that scrolls sideways. Call once per element. */
export function bindCategoryNav(nav: HTMLElement, onSelect: (id: string) => void): void {
  bindChipRow(nav, onSelect);
  nav.addEventListener('wheel', e => {
    if (nav.scrollWidth <= nav.clientWidth + 1 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    nav.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
}
