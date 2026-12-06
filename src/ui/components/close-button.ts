import type { TextKey } from '../../i18n';

/**
 * The close X at the corner of a card panel (#1112). It is the screen's own Back button: same id, same handlers,
 * same place in `historyBackSelector`, so every dismiss path still activates one button. The label stays real
 * button text (a screen may rewrite it) and names the control; CSS hides it and draws the X.
 * Put it as a direct child of the card (`.cv`), outside `.actions`, so the panel (not the scrolling card) positions it.
 * The label sits in its own span (#2014): the X draws its glyph with both of the button's pseudo-elements, so the span's
 * `::before` carries the touch hit-area extender. Rewrite the label through `closeLabel()`, never the button's textContent.
 */
export function closeButton(id: string, labelKey: TextKey): string {
  return `<button id="${id}" class="pclose" type="button"><span class="x-label" data-i18n="${labelKey}"></span></button>`;
}

/** The element that holds a close X's label text (#2014); writing the button's textContent would drop the hit-area span. */
export function closeLabel(button: HTMLElement): HTMLElement {
  return button.querySelector<HTMLElement>(':scope > .x-label') ?? button;
}
