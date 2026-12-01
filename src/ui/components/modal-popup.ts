/**
 * A modal popup over a screen (#1763): the rules popup of the tournament setup and the weekly event popup. SPIKE #1794:
 * `pop` is a native `<dialog>` opened with `showModal()`, so the browser makes the rest of the page inert, keeps the
 * focus inside and sends Escape as `cancel`. The close button, a tap on the backdrop, Escape and Back close it and give the
 * focus back to the opener; leaving the screen closes it too. `pop` is the backdrop element and the dialog (class
 * `modal-pop`), a child of `host`; it keeps `role="dialog"`, `aria-modal` and `hidden` in sync for the menu keyboard and
 * the Back step (ui/keyboard-nav.ts, ui/menu-nav.ts).
 */
export function mountModalPopup(parts: { pop: HTMLDialogElement; host: HTMLElement; opener: HTMLElement; closeButton: HTMLElement }) {
  const { pop, host, opener, closeButton } = parts;
  let shown = false;
  /** False when it was already open. */
  function open(): boolean {
    if (shown) return false;
    shown = true;
    pop.hidden = false; pop.showModal(); opener.setAttribute('aria-expanded', 'true');
    closeButton.focus();
    return true;
  }
  /** `restoreFocus` is false when the screen is left or the popup loses its reason: nothing there should take the focus. */
  function close(restoreFocus = true): void {
    if (!shown) return;
    shown = false; if (pop.open) pop.close(); pop.hidden = true;
    opener.setAttribute('aria-expanded', 'false');
    if (restoreFocus) opener.focus();
    else if (document.activeElement === opener) opener.blur();
  }
  closeButton.addEventListener('click', () => close());
  pop.addEventListener('click', e => { if (e.target === pop) close(); });
  // Back (Escape, gamepad B) reaches an open dialog as this event (ui/menu-nav.ts).
  pop.addEventListener('dialog-close', () => close());
  // Escape arrives as `cancel`. Chrome's close watcher may make it uncancelable without a fresh user activation and close
  // the dialog itself: `close` keeps the state in step then.
  pop.addEventListener('cancel', e => { e.preventDefault(); close(); });
  // `close` is queued as a task: after a fast reopen it arrives while the dialog is open again, and must not close it.
  pop.addEventListener('close', () => { if (!pop.open) close(); });
  // Escape stays out of the screen's Back step; every other key goes on to the menu keyboard, which scopes its arrows to an
  // open modal dialog (ui/keyboard-nav.ts).
  // The native modal lets Tab leave the page after the last control (to the browser UI, or the parent of a frame): the
  // popup keeps its own Tab ring.
  pop.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.stopPropagation(); return; }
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
