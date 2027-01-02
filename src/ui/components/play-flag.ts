import type { TextKey } from '../../i18n';

/** The small flag on a card of the PLAY panel (#3328). It stands on the card's top edge, so it covers neither picture nor name (mode-select.css). */
export const playFlag = (word: TextKey): string => `<span class="mode-flag" data-i18n="${word}"></span>`;
