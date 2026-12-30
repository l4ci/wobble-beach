import { dismissStack } from '../dismiss-stack';

/** The open popups of each screen. */
const openPopups = new WeakMap<HTMLElement, Set<(restoreFocus: boolean) => void>>();
/** Closes the popups of a screen that something else covers now. The focus belongs to what covers it. */
export function closePopups(host: HTMLElement): void { openPopups.get(host)?.forEach(close => { close(false); }); }

/**
 * A modal popup over a screen (#1763): the rules popup of the tournament setup and the weekly event popup. While it is
 * open every other child of `host` is inert, so focus stays inside and the background takes no tap. The close button, a
 * tap on the backdrop, Escape and Back close it and give the focus back to the opener; leaving the screen closes it too.
 * `pop` is the backdrop element and the dialog (`role="dialog"`, `aria-modal`, class `modal-pop`), a child of `host`.
 * A menu (#2888) has no close button; `first` names the row that gets the focus.
 */
export function mountModalPopup(parts: { pop: HTMLElement; host: HTMLElement; opener: HTMLElement; /** Takes the focus on close when the opener left the view meanwhile. */ heir?(): HTMLElement } & ({ closeButton: HTMLElement } | { first(): HTMLElement | null })) {
  const { pop, host } = parts;
  let { opener } = parts;
  const setBackgroundInert = (inert: boolean): void => {
    for (const child of [...host.children] as HTMLElement[]) if (child !== pop) child.inert = inert;
  };
  let shown = false;
  let leaveStack: (() => void) | null = null;
  /** False when it was already open. `from`: the button that opened it, when several can. */
  function open(from = parts.opener): boolean {
    if (shown) return false;
    opener = from;
    shown = true;
    openPopups.set(host, (openPopups.get(host) ?? new Set()).add(close));
    setBackgroundInert(true);
    pop.hidden = false; opener.setAttribute('aria-expanded', 'true');
    ('first' in parts ? parts.first() : parts.closeButton)?.focus();
    // Back (Escape through the menu, gamepad B, the X) closes the popup before it leaves the screen (ui/dismiss-stack.ts).
    // A popup the player cannot see (its screen hidden by a class, not the `hidden` the observer watches) closes without
    // taking the Back or the focus.
    const seen = (): boolean => pop.getClientRects().length > 0;
    leaveStack = dismissStack.push({ seen, close: () => { const was = seen(); close(was); return was; } });
    return true;
  }
  /** `restoreFocus` is false when the screen is left or the popup loses its reason: nothing there should take the focus. */
  function close(restoreFocus = true): void {
    if (!shown) return;
    shown = false; pop.hidden = true; setBackgroundInert(false);
    openPopups.get(host)?.delete(close);
    leaveStack?.(); leaveStack = null;
    opener.setAttribute('aria-expanded', 'false'); if (restoreFocus) (parts.heir && !opener.getClientRects().length ? parts.heir() : opener).focus();
  }
  if ('closeButton' in parts) parts.closeButton.addEventListener('click', () => close());
  pop.addEventListener('click', e => { if (e.target === pop) close(); });
  // The popup owns Escape and the Tab ring. Every other key goes on to the menu keyboard, which scopes its arrows to an
  // open modal dialog (ui/keyboard-nav.ts).
  pop.addEventListener('keydown', e => {
    if (!shown) return;   // closed for a window that has not taken the focus yet: the key belongs to that window
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    const items = [...pop.querySelectorAll<HTMLElement>('button,input,[tabindex="0"]')]
      .filter(node => !(node as HTMLButtonElement).disabled && !node.hidden && node.offsetParent !== null && !node.closest('[role=listbox]'));
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (!first) return;
    const outside = !pop.contains(active);
    if (e.shiftKey ? active !== first && !outside : active !== last && !outside) return;
    e.preventDefault(); e.stopPropagation(); (e.shiftKey ? last : first).focus();
  });
  const leaving = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { if (host.hidden) close(false); });
  leaving?.observe(host, { attributes: true, attributeFilter: ['hidden'] });
  return { open, close, dispose(): void { leaving?.disconnect(); close(false); } };
}
