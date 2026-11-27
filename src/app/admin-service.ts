import type { AdminAccounts, AdminStats } from '@wobble/shared';
import { ROUTES } from '@wobble/shared/protocol';
import type { AccountView } from '../ui/contracts/account';
import type { AdminView } from '../ui/contracts/admin';
import type { AccountReply, AccountRequests } from './account-request';

interface AdminDeps {
  /** The account adapter (session of the identity); null without an account API. */
  api: AccountRequests | null;
  account(): AccountView;
  refreshAccount(): Promise<void>;
  changed(): void;
}
/** The admin routes carry the session cookie alone: no device secret, and no CSRF token on these reads. */
const SESSION_ONLY = { session: 'required', device: 'none' } as const;
const statusOf = (res: AccountReply): number => res.kind === 'signed-out' ? 0 : res.status;

/** Uses the existing account cookie and identity; aggregates never enter persisted saves. */
export function createAdminService(d: AdminDeps) {
  let generation = 0, request = 0, stats: AdminStats | null = null;
  let accounts: AdminAccounts | null = null, pageRequest = 0;
  let accountsStatus: AdminView['status'] = 'idle';
  let status: AdminView['status'] = 'idle';
  let previousSession = d.account().session, previousKey = authKey();
  let deniedSession: AccountView['session'] | undefined;
  function authKey(): string {
    const a = d.account(), s = a.session;
    return JSON.stringify([s?.accountId, s?.isAdmin, s?.csrfToken, a.busy, a.pendingConfirmation, a.pendingDeletion, a.status]);
  }
  function sync(): void {
    const session = d.account().session, key = authKey();
    if (session === previousSession && key === previousKey) return;
    if (session !== previousSession) deniedSession = undefined;
    previousSession = session; previousKey = key; generation++; request++;
    stats = null; status = 'idle'; accounts = null; accountsStatus = 'idle'; pageRequest++;
  }
  function allowed(): boolean {
    sync(); const a = d.account();
    return d.api !== null && a.enabled && !!a.session?.isAdmin && !a.busy && !a.pendingConfirmation && !a.pendingDeletion
      && a.status !== 'error' && a.status !== 'unavailable' && a.status !== 'rate-limited' && a.status !== 'cloud-deleted'
      && deniedSession !== a.session;
  }
  const view: AdminView = {
    get allowed() { return allowed(); },
    get stats() { return allowed() ? stats : null; },
    get accounts() { return allowed() ? accounts : null; },
    get accountsStatus() { return allowed() ? accountsStatus : 'denied'; },
    get status() { return allowed() ? status : 'denied'; },
  };
  async function refresh(): Promise<void> {
    if (!allowed()) { stats = null; d.changed(); return; }
    const auth = generation, current = ++request;
    stats = null; status = 'loading'; d.changed();
    const currentRequest = () => { sync(); return auth === generation && current === request && allowed(); };
    try {
      const reply = await d.api!.send(ROUTES.adminStats, { auth: SESSION_ONLY });
      const res = { status: statusOf(reply), ok: reply.kind === 'ok' }, data = reply.kind === 'ok' ? reply.body : null;
      if (!currentRequest()) return;
      if (res.status === 401 || res.status === 403) {
        deniedSession = d.account().session; stats = null; accounts = null; status = 'denied'; accountsStatus = 'denied'; generation++; d.changed();
        await d.refreshAccount(); sync(); return;
      }
      if (!res.ok || !ROUTES.adminStats.res(data)) throw new Error('bad reply');
      stats = data; status = 'ready';
    } catch { if (currentRequest()) { stats = null; status = 'error'; } }
    finally { d.changed(); }
  }
  async function loadAccounts(cursor?: string): Promise<void> {
    if (!allowed()) { accounts = null; d.changed(); return; }
    const auth = generation, current = ++pageRequest;
    accounts = null; accountsStatus = 'loading'; d.changed();
    const currentRequest = () => { sync(); return auth === generation && current === pageRequest && allowed(); };
    try {
      const query = cursor === undefined ? '' : `?cursor=${encodeURIComponent(cursor)}`;
      const reply = await d.api!.send(ROUTES.adminAccounts, { auth: SESSION_ONLY, query });
      const res = { status: statusOf(reply), ok: reply.kind === 'ok' }, data = reply.kind === 'ok' ? reply.body : null;
      if (!currentRequest()) return;
      if (res.status === 401 || res.status === 403) {
        deniedSession = d.account().session; stats = null; accounts = null; status = 'denied'; accountsStatus = 'denied'; generation++; d.changed();
        await d.refreshAccount(); sync(); return;
      }
      if (!res.ok || !ROUTES.adminAccounts.res(data)) throw new Error('bad reply');
      accounts = data; accountsStatus = 'ready';
    } catch { if (currentRequest()) { accounts = null; accountsStatus = 'error'; } }
    finally { d.changed(); }
  }
  return { view, refresh, loadAccounts, syncAuth() { sync(); d.changed(); } };
}
