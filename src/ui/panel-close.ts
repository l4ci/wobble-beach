/**
 * The panel's own close (#1116). A screen change hides the card at once; for 200 ms the same card and panel stay on screen and play the out
 * animation (`.cardwrap.is-closing` in base.css). The panel is inert meanwhile, so the screen behind takes input at once.
 */

/** The close ends after this long if its `animationend` never comes (animations off). Longer than the panel token `--motion-panel` (200 ms). */
export const PANEL_CLOSE_FALLBACK_MS = 600;

let endClose: (() => void) | null = null;

/** Runs a screen change; when it closes the open card panel, the real panel plays the close. A close still running ends first, so a new card opens clean. */
export function withPanelClose(change: () => void): void {
  endClose?.();
  const panel = document.getElementById('cardwrap'), menu = document.getElementById('menu');
  const card = panel?.querySelector<HTMLElement>('.cv:not([hidden])') ?? null;
  const rect = panel && card && card.id !== 'm-inventory' ? panel.getBoundingClientRect() : null;   // the wardrobe side panel does not close this way
  const display = card ? getComputedStyle(card).display : '';
  const title = document.getElementById('m-title'), titleBefore = title?.textContent ?? '';
  change();
  if (!panel || !card || !rect || rect.width === 0 || !menu || menu.classList.contains('hidden') || panel.querySelector('.cv:not([hidden])')) return;
  // The change hid the card; keep it and the panel shown where they were, without input.
  card.style.setProperty('display', display, 'important');
  Object.assign(panel.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  panel.classList.add('is-closing');
  panel.inert = true;
  panel.setAttribute('aria-hidden', 'true');
  // Back handlers reset the shared ribbon title right after the change; the closing panel keeps the one the player saw and the last wanted one returns at the end.
  let wanted = title?.textContent ?? '';
  const keepTitle = new MutationObserver(() => {
    wanted = title!.textContent ?? '';
    keepTitle.disconnect();
    title!.textContent = titleBefore;
    keepTitle.observe(title!, { childList: true, characterData: true, subtree: true });
  });
  if (title) {
    if (wanted !== titleBefore) title.textContent = titleBefore;
    keepTitle.observe(title, { childList: true, characterData: true, subtree: true });
  }
  let timer = 0;
  const end = (): void => {
    clearTimeout(timer);
    keepTitle.disconnect();
    if (title && title.textContent === titleBefore) title.textContent = wanted;
    panel.removeEventListener('animationend', onEnd);
    panel.classList.remove('is-closing');
    panel.inert = false;
    panel.removeAttribute('aria-hidden');
    for (const property of ['left', 'top', 'width', 'height']) panel.style.removeProperty(property);
    card.style.removeProperty('display');
    if (endClose === end) endClose = null;
  };
  const onEnd = (e: AnimationEvent): void => { if (e.target === panel && e.animationName === 'panel-fade-out') end(); };
  if (panel.getAnimations().length === 0) { end(); return; }
  endClose = end;
  panel.addEventListener('animationend', onEnd);
  timer = window.setTimeout(end, PANEL_CLOSE_FALLBACK_MS);
}
