import type { MenuAction } from '../input/types';
/** The keyboard side of a result board that opens over the court (#1661, #2240): one frame is `show`, the screen's own updates, `settle`. */
export interface BoardFocus {
  /** Opens or closes the board; false while it is closed. Closing gives a focus inside back to the opener. */
  show(visible: boolean): boolean;
  /** After the buttons are up to date: the first action takes the focus on open, and from a focused action that went away. */
  settle(): void;
}

/** The result boards, for a gamepad: over the court no menu is open, so the menu's pad navigation does not run there. */
const boards: ((action?: MenuAction) => boolean)[] = [];
/** Whether a result board is on top and takes the pad. With an action: runs it there. */
export const resultBoardPad = (action?: MenuAction): boolean => boards.some(board => board(action));

/**
 * Modal for the keyboard: Tab and Shift+Tab cycle through the board's actions and the shared toolbar, and a Tab from the page (after a tap
 * on the court) comes back in. Focus anywhere else, or a layer above the board, keeps the browser's own Tab.
 * `order`: selectors inside `el`, one after the other, each in DOM order; the first usable button is the first action.
 */
export function createBoardFocus(el: HTMLElement, ...order: string[]): BoardFocus {
  /** Pointer and touch input never get automatic focus (the `keyboard-nav.ts` rule); a key press since the last pointer press does. */
  let keyboardInput = false;
  /** The focus before the board opened, to go back to when it closes. */
  let opener: HTMLElement | null = null;
  let opening = false, holding = false;
  document.addEventListener('pointerdown', () => { keyboardInput = false; }, true);
  document.addEventListener('keydown', () => { keyboardInput = true; }, true);

  const reachable = (b: HTMLElement): boolean => !b.closest('[hidden], [inert]') && b.getClientRects().length > 0;
  const usable = (within: ParentNode, selector: string): HTMLButtonElement[] =>
    [...within.querySelectorAll<HTMLButtonElement>(selector)].filter(b => !b.disabled && reachable(b));
  const actions = (): HTMLButtonElement[] => order.flatMap(selector => usable(el, selector));
  /** A menu layer (settings over the ended match, the pause card) or another modal dialog above the board owns the keyboard. */
  const coveredByLayer = (): boolean => !!document.querySelector('#menu:not(.hidden), [role="dialog"][aria-modal="true"]:not([hidden])');
  const focusIn = (target: HTMLElement | undefined): void => target?.focus({ preventScroll: true });

  document.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || el.hidden || coveredByLayer()) return;
    const ring = [...actions(), ...usable(document, '#app-controls button')]; if (!ring.length) return;
    const active = document.activeElement, at = ring.indexOf(active as HTMLButtonElement);
    if (at < 0 && active && active !== document.body && active !== document.documentElement) return;
    e.preventDefault();
    focusIn(at < 0 ? ring[e.shiftKey ? ring.length - 1 : 0] : ring[(at + (e.shiftKey ? -1 : 1) + ring.length) % ring.length]);
  });

  boards.push(action => {
    if (el.hidden || coveredByLayer()) return false;
    const ring = actions(), at = ring.indexOf(document.activeElement as HTMLButtonElement);
    // With no button focused, the first confirm only takes the primary: a jump pressed as the match ends starts no new one,
    // and the same press may skip the reward bar (#2300).
    if (action === 'confirm') { if (at < 0) focusIn(ring[0]); else ring[at]!.click(); }
    else if (action === 'left' || action === 'up') focusIn(ring.at(at < 0 ? 0 : at - 1));
    else if (action === 'right' || action === 'down') focusIn(ring[(at + 1) % ring.length]);
    return true;
  });

  return {
    show(visible) {
      const focused = document.activeElement as HTMLElement | null;
      opening = el.hidden && visible; holding = !el.hidden && !!focused && el.contains(focused);
      if (opening) opener = focused && focused !== document.body ? focused : null;
      if (el.hidden === visible) el.hidden = !visible;
      if (visible) return true;
      const back = opener; opener = null;
      if (holding) { if (back?.isConnected && reachable(back)) focusIn(back); else focused?.blur(); }
      return false;
    },
    settle() {
      const active = document.activeElement as HTMLButtonElement | null;
      if ((opening && keyboardInput) || (holding && (!active || !el.contains(active) || active.disabled || active.closest('[hidden]')))) focusIn(actions()[0]);
    },
  };
}
