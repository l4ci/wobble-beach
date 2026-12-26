import type { TextKey } from '../../i18n';
import type { AccountUi } from '../contracts/account';

/** The account state in words (#2888): the last line of the home menu, and the mark on the profile button. */
export interface AccountLine {
  /** `ok`: the save is in sync. `warn`: the account needs the player. `off`: neither is known or needed now. `local`: a guest. */
  readonly tone: 'ok' | 'warn' | 'off' | 'local';
  readonly text: TextKey;
  readonly hint?: TextKey;
  /** The account's address, in place of a hint. */
  readonly detail?: string;
  /** The label of the line's one button. */
  readonly go: TextKey;
  /** The button is the thing to press now. */
  readonly hot: boolean;
}

/** Account statuses after a session read that got no answer: who plays is unknown. */
const NO_ANSWER: ReadonlySet<string> = new Set(['error', 'unavailable', 'rate-limited']);

const open = (tone: AccountLine['tone'], text: TextKey, extra: Pick<AccountLine, 'hint' | 'detail'> = {}): AccountLine =>
  ({ tone, text, go: 'account.title', hot: tone === 'warn', ...extra });
const unsaved = (text: TextKey): AccountLine => open('warn', text, { hint: 'account.line.unsaved' });

/**
 * One state, null without the account service. A choice only the player can make goes before `online`; a failed sync does not, as the
 * save goes out by itself once the device is online again (account-schedule.ts). A save on its way has no mark: it is not in sync yet and
 * needs nobody.
 */
export function accountLine(account: Pick<AccountUi, 'ready' | 'view' | 'saves'> | null | undefined, online: boolean): AccountLine | null {
  if (!account?.view.enabled) return null;
  const { view, ready } = account, save = account.saves?.view;
  if (view.pendingConfirmation) return open('warn', 'account.status.pending');
  if (!view.session) {
    if (!ready) return open('off', 'account.title');
    // This device holds an account's save: without an answer about the session its player is not a guest.
    if (save?.scope != null && NO_ANSWER.has(view.status)) {
      return online ? open('off', 'account.status.unavailable') : open('off', 'account.line.offline', { hint: 'account.line.offlineHint' });
    }
    return { tone: 'local', text: 'account.line.local', hint: 'account.line.localHint', go: 'account.line.signin', hot: true };
  }
  switch (save?.status) {
    case 'conflict': return unsaved('account.status.conflict');
    case 'device-bound': return unsaved('account.line.device');
    case 'disabled': return unsaved('account.status.disabled');
    case 'paused': return unsaved('account.status.paused');
    case 'local-error': return unsaved('account.status.local-error');
  }
  if (!online) return open('off', 'account.line.offline', { hint: 'account.line.offlineHint' });
  switch (save?.status) {
    case 'ready': return open('ok', 'account.status.synced', view.session.email ? { detail: view.session.email } : {});
    case 'error': return unsaved('account.status.saveError');
    case 'rate-limited': return open('off', 'account.status.saveRateLimited', { hint: 'account.status.saveRateLimited.hint' });
    default: return open('off', 'account.line.saving');
  }
}
