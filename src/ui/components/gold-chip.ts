import { esc } from '../dom';

/** The one coin of the gold balance (#1238): main menu, shop and wardrobe draw this icon. */
export const GOLD_COIN = '<svg class="gold-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="var(--sun)" stroke="currentColor" stroke-width="2"/><path d="M12 7v10M9 10h5a2 2 0 0 1 0 4H9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/**
 * Header row of the shop and wardrobe overlays (#1238): the gold balance at the ribbon's left, the rarity help ("Rarity ?") at its right.
 * `prefix` names the ids: `<prefix>-gold` for the amount, `<prefix>-rarity-help` for the help host. `middle` is markup between the two.
 */
export function overlayHeadHtml(prefix: string, middle = ''): string {
  const p = esc(prefix);
  return `<div class="ov-head"><div class="gold-chip"><span class="sr-only" data-i18n="screens.common.yourGold"></span>${GOLD_COIN}<b id="${p}-gold" aria-live="polite">0</b></div>${middle}` +
    `<div class="rarity-help" id="${p}-rarity-help"></div></div>`;
}
