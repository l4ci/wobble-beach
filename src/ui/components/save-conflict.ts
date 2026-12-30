import type { AccountSaveCandidate, AccountSaveConflict, AccountUi } from '../contracts/account';
import { esc } from '../dom';
import { t } from '../../i18n';
import { boardHtml } from './board';
import { collectionSummary } from './collection-summary';

/** The slice of `UiContext` the popup reads. */
export interface SaveConflictPorts { cloud?: { account: Pick<AccountUi, 'saves'> } | null }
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
 * The beach board on its native modal host (#1720). The ribbon names the place, "Konto", which fits every language on a
 * 320px phone; the step title is the body's wrapping headline and the dialog's name. Each step writes body and footer.
 */
const HTML = boardHtml({ id: 'save-conflict', titleKey: 'account.title', modal: true, body: '', foot: '' });
interface Step { title: string; body: string; foot: string }

/**
 * Blocking overlay for the one question of a sync conflict: which of the two saves stays. A beach board on a native
 * modal `<dialog>` traps focus. The second step names the save that is deleted for good; nothing is merged.
 */
export function mountSaveConflict(root: HTMLElement, ports: SaveConflictPorts, options: SaveConflictOptions = {}): SaveConflictHandle {
  root.insertAdjacentHTML('beforeend', HTML);
  const dialog = root.lastElementChild as HTMLDialogElement;
  dialog.setAttribute('aria-labelledby', 'save-conflict-step');
  dialog.setAttribute('aria-describedby', 'save-conflict-text');
  const body = dialog.querySelector<HTMLElement>('.board-body')!, foot = dialog.querySelector<HTMLElement>('.board-foot')!;
  let shown: AccountSaveConflict | null = null;
  let keep: Side | null = null;
  let lastHtml = '';
  let origin: HTMLElement | null = null;
  let settling = false;

  const card = (c: AccountSaveCandidate, side: Side, busy: boolean): string =>
    `<div class="sc-card" data-save="${side}"><p class="sc-place"><b>${esc(place(c))}</b></p><p class="sc-sum">${esc(collectionSummary(c))}</p>`
    + `<div class="actions"><button class="btn primary" data-keep="${side}"${busy ? ' disabled' : ''}>${esc(t('account.save.keep'))}</button></div></div>`;

  function step(conflict: AccountSaveConflict, busy: boolean): Step {
    const off = busy ? ' disabled' : '';
    if (keep) {
      const kept = conflict[keep], deleted = conflict[keep === 'local' ? 'other' : 'local'];
      const text = t('account.save.confirmText', { kept: `${place(kept)} (${collectionSummary(kept)})`, deleted: `${place(deleted)} (${collectionSummary(deleted)})` });
      return { title: t('account.save.confirmTitle'), body: `<p id="save-conflict-text">${esc(text)}</p>`,
        foot: `<button class="btn" data-act="back"${off}>${esc(t('account.save.back'))}</button><button class="btn danger-fill" data-act="confirm"${off}>${esc(t('account.save.confirmGo'))}</button>` };
    }
    const note = options.guestImportNote?.() ? `<p class="sc-note">${esc(t('account.save.guestImportNote'))}</p>` : '';
    return { title: t('account.save.title'), body: `<p id="save-conflict-text">${esc(t('account.save.text'))}</p>${note}`
      + `<div class="sc-cards">${card(conflict.local, 'local', busy)}${card(conflict.other, 'other', busy)}</div>`,
    foot: `<button class="btn" data-act="later">${esc(t('account.save.later'))}</button>` };
  }

  function paint(focusFirst: boolean): void {
    const saves = ports.cloud?.account.saves;
    if (!shown || !saves) return;
    const next = step(shown, saves.view.busy || settling), key = `${next.title}\n${next.body}\n${next.foot}`;
    if (key === lastHtml) return;
    lastHtml = key;
    body.innerHTML = `<h2 id="save-conflict-step" class="sc-heading">${esc(next.title)}</h2>${next.body}`;
    foot.innerHTML = next.foot;
    // A rebuild drops focus; a step change puts it on the safe choice, a busy toggle keeps the player's place.
    if (focusFirst) (dialog.querySelector('[data-act="back"], [data-keep]') as HTMLElement | null)?.focus();
  }

  function render(): void {
    if (!dialog.open) return;
    const conflict = ports.cloud?.account.saves?.view.conflict ?? null;
    if (!conflict) { close(); return; }
    if (conflict !== shown) { shown = conflict; keep = null; lastHtml = ''; paint(true); return; }
    paint(false);
  }

  function open(): void {
    const saves = ports.cloud?.account.saves;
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
    const saves = ports.cloud?.account.saves;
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
    if (choice === 'local' || choice === 'other') { if (!ports.cloud?.account.saves?.view.busy) { keep = choice; lastHtml = ''; paint(true); } }
    else if (act === 'back') { if (!settling) { keep = null; lastHtml = ''; paint(true); } }
    else if (act === 'confirm') void confirm();
    else if (act === 'later') later();
  });
  // Escape means "decide later"; it never picks a side. Global game controls must not receive keys pressed inside this modal.
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (!settling) later(); });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  return { open, close, render, isOpen: () => dialog.open };
}
