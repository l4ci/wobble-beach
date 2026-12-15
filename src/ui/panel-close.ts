/**
 * The panel's own close (#1116). A screen change hides the card at once; for 200 ms the same card and panel stay on screen and play the out
 * animation (`.cardwrap.is-closing` in base.css). The panel is inert meanwhile, so the screen behind takes input at once.
 */
import { uiSound } from '../audio/ui-sounds';

/** The close ends after this long if its `animationend` never comes (animations off). Longer than the panel token `--motion-panel` (200 ms). */
export const PANEL_CLOSE_FALLBACK_MS = 600;

/** What one card panel keeps between screen changes. It belongs to that panel: no close state is shared by the module (#2221). */
interface PanelState {
  /** Ends the close animation still playing, else null. */
  endClose: (() => void) | null;
  seenTitle: string;
  watching: { title: HTMLElement; observers: [MutationObserver, ResizeObserver] } | null;
  lastSize: readonly [number, number] | null;
  /** Ends the dim-level carry-over of the last card opened during a close. */
  endDimCarry: (() => void) | null;
}
const panelStates = new WeakMap<HTMLElement, PanelState>();
function stateOf(panel: HTMLElement): PanelState {
  let state = panelStates.get(panel);
  if (!state) panelStates.set(panel, state = { endClose: null, seenTitle: '', watching: null, lastSize: null, endDimCarry: null });
  return state;
}

const openCard = (panel: HTMLElement | null): HTMLElement | null => panel?.querySelector<HTMLElement>('.cv:not([hidden])') ?? null;

/**
 * The ribbon title the player last saw while a card was open. A `leave()` writes the home title before the router call, so the value at the
 * start of a change is already wrong; this one is only updated while a card is open (the observer runs after the task that hid the card).
 */
function watchTitle(state: PanelState, panel: HTMLElement, title: HTMLElement): void {
  if (state.watching?.title === title) return;
  state.watching?.observers.forEach(observer => observer.disconnect());
  state.seenTitle = title.textContent ?? '';
  state.lastSize = null;
  const titles = new MutationObserver(() => { if (openCard(panel)) state.seenTitle = title.textContent ?? ''; });
  titles.observe(title, { childList: true, characterData: true, subtree: true });
  // A leave() that writes the home title before the router call already changes the ribbon, hence the size; the last size measured while a card was open stays right.
  const sizes = new ResizeObserver(() => { if (openCard(panel) && panel.offsetWidth > 0) state.lastSize = [panel.offsetWidth, panel.offsetHeight]; });
  sizes.observe(panel);
  state.watching = { title, observers: [titles, sizes] };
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
  const state = panel ? stateOf(panel) : null;
  if (panel && state && title) watchTitle(state, panel, title);
  const card = openCard(panel);
  // The layout box ignores the opening's scale; the out animation starts from whatever the opening has reached. The panel is centred, so when a leave()
  // has already changed its size the kept size keeps the old centre.
  const size = state?.lastSize ?? (panel ? [panel.offsetWidth, panel.offsetHeight] as const : null);
  const box = panel && size && card && card.id !== 'm-inventory'
    ? [panel.offsetLeft + (panel.offsetWidth - size[0]) / 2, panel.offsetTop + (panel.offsetHeight - size[1]) / 2, size[0], size[1]] as const : null;
  const now = panel ? getComputedStyle(panel) : null;
  const from = now && { opacity: now.opacity, translate: now.translate, scale: now.scale };
  const display = card ? getComputedStyle(card).display : '';
  const dimKind = (panel?.dataset.dim as 'brand' | 'plain' | undefined) ?? (menu?.querySelector('#m-brand:not([hidden])') ? 'brand' : 'plain');
  const level = menu && (card || state?.endClose) ? dimLevel(menu, dimKind) : 1;
  change();
  const opens = !card && !!openCard(panel), closes = !!card && !openCard(panel);
  // Every routed panel opens and closes here, so each one sounds without its own code (#2299); card to card is a press, not a close.
  if (opens) uiSound('open'); else if (closes && menu && !menu.classList.contains('hidden')) uiSound('close');
  // A change that leaves a card open keeps a running carry-over: a link from card to card must not restart the dim that is still fading in.
  if (!openCard(panel)) state?.endDimCarry?.();
  if (!panel || !state || !menu) return;
  if (openCard(panel)) {
    const opened = state.endClose !== null;
    state.endClose?.();
    // The size kept for the card before is not this card's; until the observer has measured this one, a close reads the live box.
    state.lastSize = null;
    if (opened) {   // a card opens during a close: its dim starts from the level the closing dim reached, so it does not flash off and on
      state.endDimCarry?.();
      menu.style.setProperty('--dim-level', String(level));
      const carryOver = (e: AnimationEvent): void => { if (e.target === menu && e.animationName.startsWith('dim-')) done(); };
      const done = (): void => { menu.removeEventListener('animationend', carryOver); menu.style.removeProperty('--dim-level'); if (state.endDimCarry === done) state.endDimCarry = null; };
      menu.addEventListener('animationend', carryOver);
      state.endDimCarry = done;
      if (!document.getAnimations().some(a => (a.effect as KeyframeEffect | null)?.target === menu && /^dim-/.test((a as CSSAnimation).animationName))) done();   // no dim animation runs: nothing to carry
    }
    if (title) state.seenTitle = title.textContent ?? '';
    return;
  }
  if (!card || !box || !from || box[2] === 0 || menu.classList.contains('hidden')) return;
  state.endClose?.();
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
  const kept = state.seenTitle;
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
    if (state.endClose === end) state.endClose = null;
  };
  const onEnd = (e: AnimationEvent): void => { if (e.target === panel && e.animationName === 'panel-fade-out') end(); };
  if (panel.getAnimations().length === 0) { end(); return; }
  state.endClose = end;
  panel.addEventListener('animationend', onEnd);
  timer = window.setTimeout(end, PANEL_CLOSE_FALLBACK_MS);
}
