import { closestTarget } from '../ui/dom';

/**
 * Cards in #cardwrap act as dialogs (#839). While one is open, the page behind it (canvas, help line, version)
 * leaves the accessibility tree; the toolbar stays reachable on purpose. When the last card closes, focus returns
 * to the control that opened it. `aria-hidden` rather than `inert`: the home screen forwards clicks to the canvas.
 */
export function attachCardDialog(menu: HTMLElement, cardwrap: HTMLElement, behind: readonly HTMLElement[]): () => void {
  let open = false;
  let opener: HTMLElement | null = null;
  let candidate: HTMLElement | null = null;
  const cardOpen = (): boolean => !menu.classList.contains('hidden') && cardwrap.querySelector('.cv:not([hidden])') !== null;
  // Capture phase: runs before the handler that opens the card, so it still sees the pressed control.
  const onClick = (e: Event): void => {
    if (open) return;
    const control = closestTarget(e, 'button, a[href], [tabindex]');
    candidate = control && !cardwrap.contains(control) ? control : null;
  };
  menu.addEventListener('click', onClick, true);
  const visible = (el: HTMLElement): boolean => el.isConnected && el.getClientRects().length > 0;
  function sync(): void {
    const next = cardOpen();
    if (next === open) return;
    open = next;
    for (const el of behind) { if (open) el.setAttribute('aria-hidden', 'true'); else el.removeAttribute('aria-hidden'); }
    if (open) { opener = candidate; candidate = null; return; }
    const target = opener; opener = null;
    // A screen that already placed focus on a visible control (Settings does) keeps it.
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && visible(active)) return;
    if (target && visible(target)) target.focus({ preventScroll: true });
  }
  const observer = new MutationObserver(sync);
  observer.observe(menu, { attributes: true, subtree: true, attributeFilter: ['hidden', 'class'] });
  sync();
  return () => { observer.disconnect(); menu.removeEventListener('click', onClick, true); };
}
