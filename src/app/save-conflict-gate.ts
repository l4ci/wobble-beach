import type { AccountSaveConflict } from '../ui/contracts/account';

interface GateDeps {
  conflict(): AccountSaveConflict | null;
  /** True only in the menu: never in a match, a running tournament, the replay viewer or an online game. */
  inMenu(): boolean;
  popup(): { open(): void; close(): void; render(): void; isOpen(): boolean };
}

/**
 * Opens the conflict popup once per conflict, and only in the menu. "Decide later" keeps the conflict but not the
 * popup: the same conflict object opens it again only after the next return to the menu.
 */
export function createSaveConflictGate(d: GateDeps): { check(): void; menuEntered(): void; later(conflict: AccountSaveConflict): void; open(): void } {
  let declined: AccountSaveConflict | null = null;
  function check(): void {
    const popup = d.popup(), conflict = d.conflict();
    if (popup.isOpen()) { popup.render(); return; }
    if (conflict && conflict !== declined && d.inMenu()) popup.open();
  }
  return {
    check,
    menuEntered() { declined = null; check(); },
    later(conflict) { declined = conflict; },
    /** The Account window's action: opens on request, in the menu only (the window itself lives there). */
    open() { const popup = d.popup(); if (d.conflict() && !popup.isOpen()) popup.open(); },
  };
}
