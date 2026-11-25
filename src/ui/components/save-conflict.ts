import type { AccountSaveCandidate, AccountSaveConflict, AccountUi } from '../contracts/account';
import { esc } from '../dom';
import { t } from '../../i18n';
import { collectionSummary } from './collection-summary';

/** The slice of `UiContext` the popup reads. */
export interface SaveConflictPorts { account?: Pick<AccountUi, 'saves'> }
export interface SaveConflictHandle {
  open(): void;
  /** Closes without a choice; the conflict stays. */
  close(): void;
  /** Re-reads the account view: a new conflict goes back to the selection, a settled one closes the popup. */
  render(): void;
  isOpen(): boolean;
}
export interface SaveConflictOptions {
  /** The player chose "Decide later" or pressed Escape. */
  onLater?(conflict: AccountSaveConflict): void;
  /** Read at each paint: true adds one line saying guest gold and items are not imported (#1347). Absent: no line. */
  guestImportNote?(): boolean;
}

type Side = 'local' | 'other';
const place = (c: AccountSaveCandidate): string => t(`account.save.source.${c.source}`);

/**
 * Blocking menu overlay for the one question of a sync conflict: which of the two saves stays. A native modal
 * `<dialog>` traps focus. The second step names the save that is deleted for good; nothing is merged.
 */
export function mountSaveConflict(root: HTMLElement, ports: SaveConflictPorts, options: SaveConflictOptions = {}): SaveConflictHandle {
  const dialog = document.createElement('dialog');
  dialog.id = 'save-conflict';
  dialog.className = 'save-conflict';
  dialog.setAttribute('aria-labelledby', 'save-conflict-title');
  dialog.setAttribute('aria-describedby', 'save-conflict-text');
  root.append(dialog);
  let shown: AccountSaveConflict | null = null;
  let keep: Side | null = null;
  let lastHtml = '';
  let origin: HTMLElement | null = null;
  let settling = false;

  const card = (c: AccountSaveCandidate, side: Side, busy: boolean): string =>
    `<div class="sc-card" data-save="${side}"><p class="sc-place"><b>${esc(place(c))}</b></p><p class="sc-sum">${esc(collectionSummary(c))}</p>`
    + `<button class="btn primary" data-keep="${side}"${busy ? ' disabled' : ''}>${esc(t('account.save.keep'))}</button></div>`;

  function html(conflict: AccountSaveConflict, busy: boolean): string {
    const off = busy ? ' disabled' : '';
    if (keep) {
      const kept = conflict[keep], deleted = conflict[keep === 'local' ? 'other' : 'local'];
      const text = t('account.save.confirmText', { kept: `${place(kept)} (${collectionSummary(kept)})`, deleted: `${place(deleted)} (${collectionSummary(deleted)})` });
      return `<h2 id="save-conflict-title">${esc(t('account.save.confirmTitle'))}</h2><p id="save-conflict-text">${esc(text)}</p>`
        + `<div class="sc-actions"><button class="btn" data-act="back"${off}>${esc(t('account.save.back'))}</button><button class="btn danger" data-act="confirm"${off}>${esc(t('account.save.confirmGo'))}</button></div>`;
    }
    const note = options.guestImportNote?.() ? `<p class="sc-note">${esc(t('account.save.guestImportNote'))}</p>` : '';
    return `<h2 id="save-conflict-title">${esc(t('account.save.title'))}</h2><p id="save-conflict-text">${esc(t('account.save.text'))}</p>${note}`
      + `<div class="sc-cards">${card(conflict.local, 'local', busy)}${card(conflict.other, 'other', busy)}</div>`
      + `<div class="sc-actions"><button class="btn" data-act="later">${esc(t('account.save.later'))}</button></div>`;
  }

  function paint(focusFirst: boolean): void {
    const saves = ports.account?.saves;
    if (!shown || !saves) return;
    const next = html(shown, saves.view.busy || settling);
    if (next === lastHtml) return;
    lastHtml = next;
    dialog.innerHTML = next;
    // A rebuild drops focus; a step change puts it on the safe choice, a busy toggle keeps the player's place.
    if (focusFirst) (dialog.querySelector('[data-act="back"], [data-keep]') as HTMLElement | null)?.focus();
  }

  function render(): void {
    if (!dialog.open) return;
    const conflict = ports.account?.saves?.view.conflict ?? null;
    if (!conflict) { close(); return; }
    if (conflict !== shown) { shown = conflict; keep = null; lastHtml = ''; paint(true); return; }
    paint(false);
  }

  function open(): void {
    const saves = ports.account?.saves;
    const conflict = saves?.view.conflict ?? null;
    if (!conflict || dialog.open) return;
    shown = conflict; keep = null; lastHtml = '';
    origin = document.activeElement as HTMLElement | null;
    dialog.showModal();
    paint(true);
  }

  function close(): void {
    if (dialog.open) dialog.close();
    shown = null; keep = null; lastHtml = '';
    if (origin?.isConnected) origin.focus();
    origin = null;
  }

  function later(): void {
    const conflict = shown;
    close();
    if (conflict) options.onLater?.(conflict);
  }

  async function confirm(): Promise<void> {
    const saves = ports.account?.saves;
    const side = keep;
    if (!saves || !side || settling || saves.view.busy) return;
    settling = true; paint(false);
    try { await saves.actions.resolve(side); }
    finally {
      settling = false;
      // Success clears the conflict and closes; a failure keeps both saves, so the selection shows again.
      const current = saves.view.conflict;
      if (!current) close();
      else { shown = current; keep = null; lastHtml = ''; paint(true); }
    }
  }

  dialog.addEventListener('click', event => {
    const el = (event.target as Element | null)?.closest<HTMLElement>('[data-keep],[data-act]');
    if (!el || !dialog.contains(el)) return;
    const { keep: choice, act } = el.dataset;
    if (choice === 'local' || choice === 'other') { if (!ports.account?.saves?.view.busy) { keep = choice; lastHtml = ''; paint(true); } }
    else if (act === 'back') { if (!settling) { keep = null; lastHtml = ''; paint(true); } }
    else if (act === 'confirm') void confirm();
    else if (act === 'later') later();
  });
  // Escape means "decide later"; it never picks a side. Global game controls must not receive keys pressed inside this modal.
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (!settling) later(); });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  return { open, close, render, isOpen: () => dialog.open };
}
