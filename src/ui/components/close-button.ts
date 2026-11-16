import type { TextKey } from '../../i18n';

/**
 * The close X at the corner of a card panel (#1112). It is the screen's own Back button: same id, same handlers,
 * same place in `historyBackSelector`, so every dismiss path still activates one button. The label stays real
 * button text (a screen may rewrite it) and names the control; CSS hides it and draws the X.
 * Put it as a direct child of the card (`.cv`), outside `.actions`, so the panel (not the scrolling card) positions it.
 */
export function closeButton(id: string, labelKey: TextKey): string {
  return `<button id="${id}" class="pclose" type="button" data-i18n="${labelKey}"></button>`;
}
