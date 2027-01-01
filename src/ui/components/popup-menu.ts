import '../../styles/components/popup-menu.css';
import { esc, readSafeAreaInsets } from '../dom';
import { menuZoom } from '../zoom';
import { mountModalPopup } from './modal-popup';

/** One entry: a link (`href`) or an action (`run`). `danger` sets it apart below the others. */
export type PopupMenuEntry = { id: string; label: string; danger?: boolean } & ({ href: string } | { run(): void });

const MARGIN = 8, GAP = 4;

/**
 * A small menu of a few entries beside the button that opened it (#2987). It is a `mountModalPopup` with an invisible backdrop, so a tap
 * outside, Escape and Back close it, the focus returns to the opener and the pad stays inside; a host has one menu, so one is open at a time.
 * It stands below the opener, above it where the room below is short, and follows it when the host scrolls. `host` is the screen.
 */
export function createPopupMenu(host: HTMLElement) {
  let open: { pop: HTMLElement; opener: HTMLElement; popup: ReturnType<typeof mountModalPopup> } | null = null;

  /** Closed by whatever way: the element goes with it. */
  function close(restoreFocus = false): void {
    if (!open) return;
    const last = open; open = null;
    host.removeEventListener('scroll', place); window.removeEventListener('resize', place);
    last.popup.close(restoreFocus); last.popup.dispose(); last.pop.remove();
  }
  /** Places the open menu again; it closes once its opener is gone or scrolled out of the host. */
  function place(): void {
    if (!open) return;
    const { pop, opener } = open, frame = host.getBoundingClientRect(), r = opener.getBoundingClientRect();
    if (!opener.isConnected || r.bottom <= frame.top || r.top >= frame.bottom) { close(); return; }
    const list = pop.firstElementChild as HTMLElement, box = list.getBoundingClientRect(), z = menuZoom(list), safe = readSafeAreaInsets();
    const below = r.bottom + GAP, top = below + box.height <= window.innerHeight - safe.bottom - MARGIN ? below : Math.max(safe.top + MARGIN, r.top - GAP - box.height);
    const left = Math.max(safe.left + MARGIN, Math.min(r.right, window.innerWidth - safe.right - MARGIN) - box.width);
    list.style.left = `${left / z}px`; list.style.top = `${top / z}px`;   // rects are in window pixels, style lengths grow with the menu zoom (#2584)
  }

  return {
    /** `label` names the menu, for example with the player it is about. */
    open(opener: HTMLElement, label: string, entries: readonly PopupMenuEntry[]): void {
      close();
      const pop = document.createElement('div');
      pop.className = 'modal-pop popup-menu'; pop.hidden = true;
      pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-modal', 'true'); pop.setAttribute('aria-label', label);
      pop.innerHTML = `<div class="popup-menu-list">${entries.map(e => {
        const attrs = `class="popup-menu-entry${e.danger ? ' danger' : ''}" data-entry="${esc(e.id)}"`;
        return 'href' in e ? `<a ${attrs} href="${esc(e.href)}" tabindex="0">${esc(e.label)}</a>` : `<button type="button" ${attrs}>${esc(e.label)}</button>`;
      }).join('')}</div>`;
      pop.addEventListener('click', event => {
        const entry = entries.find(e => e.id === (event.target as Element).closest<HTMLElement>('[data-entry]')?.dataset.entry);
        // A link goes its own way; the screen that opens closes the menu.
        if (entry && 'run' in entry) { close(); entry.run(); }
      });
      host.append(pop);
      const popup = mountModalPopup({ pop, host, opener, first: () => pop.querySelector<HTMLElement>('[data-entry]') });
      open = { pop, opener, popup };
      host.addEventListener('scroll', place, { passive: true }); window.addEventListener('resize', place);
      popup.open(); place();
      // The popup closes itself (backdrop, Escape, Back, the screen left): take its element away then.
      new MutationObserver((_, seen) => { if (!pop.hidden) return; seen.disconnect(); if (open?.pop === pop) close(); }).observe(pop, { attributes: true, attributeFilter: ['hidden'] });
    },
    place, close,
    isOpen: (): boolean => !!open && !open.pop.hidden,
  };
}
