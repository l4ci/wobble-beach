import { describe, expect, it } from 'vitest';
import { accountLine } from '../../../src/ui/components/account-line';
import type { AccountSaveView, AccountView } from '../../../src/ui/contracts/account';

const session = { accountId: 'a', isAdmin: false, email: 'ada@example.com', csrfToken: 'c' };
function line(o: { view?: Partial<AccountView>; save?: AccountSaveView['status']; scope?: string | null; ready?: boolean; online?: boolean }) {
  const view: AccountView = { enabled: true, session: null, pendingConfirmation: false, busy: false, status: 'idle', ...o.view };
  const saves = { view: { scope: o.scope ?? null, epoch: 0, busy: false, status: o.save ?? 'signed-out', conflict: null }, actions: {} as never };
  return accountLine({ ready: o.ready ?? true, view, saves }, o.online ?? true);
}

describe('account line of the home menu and mark of the profile button (#2888)', () => {
  it('there is no line without the account service', () => {
    expect(accountLine(null, true)).toBeNull();
    expect(line({ view: { enabled: false } })).toBeNull();
  });
  it('a guest reads that the save is only on this device and gets Sign in', () => {
    expect(line({})).toMatchObject({ tone: 'local', text: 'account.line.local', go: 'account.line.signin', hot: true });
  });
  it('shows the check only while the save is in sync', () => {
    expect(line({ view: { session }, save: 'ready' })).toMatchObject({ tone: 'ok', text: 'account.status.synced', detail: 'ada@example.com', go: 'account.title', hot: false });
    for (const save of ['pending', 'signed-out', 'rate-limited'] as const) expect(line({ view: { session }, save })?.tone, save).toBe('off');
  });
  it.each(['conflict', 'device-bound', 'disabled', 'paused', 'error', 'local-error'] as const)('%s needs the player', save => {
    expect(line({ view: { session }, save })).toMatchObject({ tone: 'warn', go: 'account.title', hot: true });
  });
  it('a received sign-in link needs the player, also for a guest', () => {
    expect(line({ view: { pendingConfirmation: true } })).toMatchObject({ tone: 'warn', text: 'account.status.pending', go: 'account.title' });
  });
  it('offline replaces the failed sync, not a choice the player must make', () => {
    expect(line({ view: { session }, save: 'error', online: false })).toMatchObject({ tone: 'off', text: 'account.line.offline', hint: 'account.line.offlineHint' });
    expect(line({ view: { session }, save: 'ready', online: false })?.tone).toBe('off');
    expect(line({ view: { session }, save: 'conflict', online: false })?.tone).toBe('warn');
  });
  it('an unanswered session read never calls an account device a guest', () => {
    expect(line({ ready: false })).toMatchObject({ tone: 'off', text: 'account.title', go: 'account.title' });
    expect(line({ scope: 'a', view: { status: 'error' }, online: false })?.text).toBe('account.line.offline');
    expect(line({ scope: 'a', view: { status: 'unavailable' } })).toMatchObject({ tone: 'off', text: 'account.status.unavailable' });
    expect(line({ view: { status: 'error' } })?.text).toBe('account.line.local');
  });
});
