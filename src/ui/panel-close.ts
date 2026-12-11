/**
 * The panel's own close (#1116). A screen change hides the card at once; for 200 ms the same card and panel stay on screen and play the out
 * animation (`.cardwrap.is-closing` in base.css). The panel is inert meanwhile, so the screen behind takes input at once.
 */
import { uiSound } from '../audio/ui-sounds';

/** The close ends after this long if its `animationend` never comes (animations off). Longer than the panel token `--motion-panel` (200 ms). */
export const PANEL_CLOSE_FALLBACK_MS = 600;

let endClose: (() => void) | null = null;
let seenTitle = '';
let watching: { panel: HTMLElement; title: HTMLElement; observers: [MutationObserver, ResizeObserver] } | null = null;
let lastSize: readonly [number, number] | null = null;
/** Ends the dim-level carry-over of the last card opened during a close. */
let endDimCarry: (() => void) | null = null;

const openCard = (panel: HTMLElement | null): HTMLElement | null => panel?.querySelector<HTMLElement>('.cv:not([hidden])') ?? null;

/**
 * The ribbon title the player last saw while a card was open. A `leave()` writes the home title before the router call, so the value at the
 * start of a change is already wrong; this one is only updated while a card is open (the observer runs after the task that hid the card).
 */
function watchTitle(panel: HTMLElement, title: HTMLElement): void {
  if (watching?.panel === panel && watching.title === title) return;
  watching?.observers.forEach(observer => observer.disconnect());
  seenTitle = title.textContent ?? '';
  lastSize = null;
  const titles = new MutationObserver(() => { if (openCard(panel)) seenTitle = title.textContent ?? ''; });
  titles.observe(title, { childList: true, characterData: true, subtree: true });
  // A leave() that writes the home title before the router call already changes the ribbon, hence the size; the last size measured while a card was open stays right.
  const sizes = new ResizeObserver(() => { if (openCard(panel) && panel.offsetWidth > 0) lastSize = [panel.offsetWidth, panel.offsetHeight]; });
  sizes.observe(panel);
  watching = { panel, title, observers: [titles, sizes] };
}

/** How far the dim has faded in (0 to 1): the home-backed scrim by its opacity, the plain dim by the alpha of the menu background. */
function dimLevel(menu: HTMLElement, kind: 'brand' | 'plain'): number {
  if (kind === 'brand') {
    const scrim = getComputedStyle(menu, '::before');
    return scrim.content === 'none' ? 0 : Number(scrim.opacity);
  }
  const style = getComputedStyle(menu), alpha = Number(style.getPropertyValue('--overlay-alpha')) || 1;
  const channels = style.backgroundColor.match(/[\d.]+/g);
  return channels && channels.length > 3 ? Number(channels[3]) / alpha : style.backgroundColor === 'rgba(0, 0, 0, 0)' ? 0 : 1;
}

/**
 * Runs a screen change; when it closes the open card panel, the real panel plays the close. A close still running ends only when the change
 * leaves a card open, so the new card opens clean; a change that opens no card leaves it playing.
 */
export function withPanelClose(change: () => void): void {
  const panel = document.getElementById('cardwrap'), menu = document.getElementById('menu'), title = document.getElementById('m-title');
  if (panel && title) watchTitle(panel, title);
  const card = openCard(panel);
  // The layout box ignores the opening's scale; the out animation starts from whatever the opening has reached. The panel is centred, so when a leave()
  // has already changed its size the kept size keeps the old centre.
  const size = lastSize ?? (panel ? [panel.offsetWidth, panel.offsetHeight] as const : null);
  const box = panel && size && card && card.id !== 'm-inventory'
    ? [panel.offsetLeft + (panel.offsetWidth - size[0]) / 2, panel.offsetTop + (panel.offsetHeight - size[1]) / 2, size[0], size[1]] as const : null;
  const now = panel ? getComputedStyle(panel) : null;
  const from = now && { opacity: now.opacity, translate: now.translate, scale: now.scale };
  const display = card ? getComputedStyle(card).display : '';
  const dimKind = (panel?.dataset.dim as 'brand' | 'plain' | undefined) ?? (menu?.querySelector('#m-brand:not([hidden])') ? 'brand' : 'plain');
  const level = menu && (card || endClose) ? dimLevel(menu, dimKind) : 1;
  change();
  const opens = !card && !!openCard(panel), closes = !!card && !openCard(panel);
  // Every routed panel opens and closes here, so each one sounds without its own code (#2299); card to card is a press, not a close.
  if (opens) uiSound('open'); else if (closes && menu && !menu.classList.contains('hidden')) uiSound('close');
  // A change that leaves a card open keeps a running carry-over: a link from card to card must not restart the dim that is still fading in.
  if (!openCard(panel)) endDimCarry?.();
  if (!panel || !menu) return;
  if (openCard(panel)) {
    const opened = endClose !== null;
    endClose?.();
    // The size kept for the card before is not this card's; until the observer has measured this one, a close reads the live box.
    lastSize = null;
    if (opened) {   // a card opens during a close: its dim starts from the level the closing dim reached, so it does not flash off and on
      endDimCarry?.();
      menu.style.setProperty('--dim-level', String(level));
      const carryOver = (e: AnimationEvent): void => { if (e.target === menu && e.animationName.startsWith('dim-')) done(); };
      const done = (): void => { menu.removeEventListener('animationend', carryOver); menu.style.removeProperty('--dim-level'); if (endDimCarry === done) endDimCarry = null; };
      menu.addEventListener('animationend', carryOver);
      endDimCarry = done;
      if (!document.getAnimations().some(a => (a.effect as KeyframeEffect | null)?.target === menu && /^dim-/.test((a as CSSAnimation).animationName))) done();   // no dim animation runs: nothing to carry
    }
    if (title) seenTitle = title.textContent ?? '';
    return;
  }
  if (!card || !box || !from || box[2] === 0 || menu.classList.contains('hidden')) return;
  endClose?.();
  // The change hid the card; keep it and the panel shown where they were, without input.
  card.style.setProperty('display', display, 'important');
  Object.assign(panel.style, { left: `${box[0]}px`, top: `${box[1]}px`, width: `${box[2]}px`, height: `${box[3]}px` });
  panel.style.setProperty('--close-opacity', from.opacity);
  panel.style.setProperty('--close-translate', from.translate);
  panel.style.setProperty('--close-scale', from.scale);
  menu.style.setProperty('--dim-level', String(level));
  panel.dataset.dim = dimKind;
  panel.classList.add('is-closing');
  panel.inert = true;
  panel.setAttribute('aria-hidden', 'true');
  // The change (or a leave() before it) may have written another ribbon title; the closing panel shows the one the player saw.
  const kept = seenTitle;
  let wanted = title?.textContent ?? '';
  const keepTitle = new MutationObserver(() => {
    wanted = title!.textContent ?? '';
    keepTitle.disconnect();
    title!.textContent = kept;
    keepTitle.observe(title!, { childList: true, characterData: true, subtree: true });
  });
  if (title) {
    if (wanted !== kept) title.textContent = kept;
    keepTitle.observe(title, { childList: true, characterData: true, subtree: true });
  }
  let timer = 0;
  const end = (): void => {
    clearTimeout(timer);
    keepTitle.disconnect();
    if (title && title.textContent === kept) title.textContent = wanted;
    panel.removeEventListener('animationend', onEnd);
    panel.classList.remove('is-closing');
    delete panel.dataset.dim;
    menu.style.removeProperty('--dim-level');
    panel.inert = false;
    panel.removeAttribute('aria-hidden');
    for (const property of ['left', 'top', 'width', 'height', '--close-opacity', '--close-translate', '--close-scale']) panel.style.removeProperty(property);
    card.style.removeProperty('display');
    if (endClose === end) endClose = null;
  };
  const onEnd = (e: AnimationEvent): void => { if (e.target === panel && e.animationName === 'panel-fade-out') end(); };
  if (panel.getAnimations().length === 0) { end(); return; }
  endClose = end;
  panel.addEventListener('animationend', onEnd);
  timer = window.setTimeout(end, PANEL_CLOSE_FALLBACK_MS);
}
