import { screensWhere, type ScreenId } from '../../config/screens';

/** Cards that open from the home screen and keep the logo visible behind the dim/blur scrim (#454). */
export const HOME_BACKED_CARDS: ReadonlySet<ScreenId> = new Set(screensWhere('brand'));

export interface BrandState { shown: boolean; behindCard: boolean }

/**
 * Brand state after `id` became the visible screen. `wasShown` means the brand is currently visible, which only
 * happens on the home screen or inside a chain of home-backed cards (home → Settings → Account); every other
 * screen hides it, so setup, pause and match cards never inherit a home origin. Onboarding hides it too: its card
 * carries its own logo, and a second one with version and tagline behind it read as a duplicate (#2166).
 */
export function brandAfterShow(wasShown: boolean, id: ScreenId): BrandState {
  if (id === 'm-step1') return { shown: true, behindCard: false };
  if (wasShown && HOME_BACKED_CARDS.has(id)) return { shown: true, behindCard: true };
  return { shown: false, behindCard: false };
}

/**
 * Persistent logo outside the routed home screen. Because it never leaves the DOM while a home-backed card is
 * open, its entrance animation does not replay on overlay round-trips; it only restarts when it is hidden.
 */
export function createMenuBrand(brand: HTMLElement, menu: HTMLElement) {
  function apply(state: BrandState): void {
    brand.hidden = !state.shown;
    brand.inert = state.behindCard;
  }
  function show(id: ScreenId): void {
    apply(brandAfterShow(!brand.hidden, id));
  }
  // Closing the menu (match start) clears the origin so a later pause/setup card cannot inherit it.
  new MutationObserver(() => { if (menu.classList.contains('hidden')) apply({ shown: false, behindCard: false }); })
    .observe(menu, { attributes: true, attributeFilter: ['class'] });
  return {
    show,
  };
}
