import type { AdminAccounts, AdminPlaytest, AdminStats } from '@wobble/shared';
import { ROUTES, type AdminConnections } from '@wobble/shared/protocol';
import type { AccountView } from '../ui/contracts/account';
import type { AdminView, PlaytestQuery } from '../ui/contracts/admin';
import type { AccountReply, AccountRequests } from './account-request';

interface AdminDeps {
  /** The account adapter (session of the identity); null without an account API. */
  api: AccountRequests | null;
  account(): AccountView;
  refreshAccount(): Promise<void>;
  changed(): void;
  /** Clock and timer of the rate-limit wait; default `Date.now` and `setTimeout`. */
  now?(): number;
  schedule?(ms: number, fn: () => void): void;
}
/** The admin routes carry the session cookie alone: no device secret, and no CSRF token on these reads. */
const SESSION_ONLY = { session: 'required', device: 'none' } as const;
const statusOf = (res: AccountReply): number => res.kind === 'signed-out' ? 0 : res.status;
/** Wait after a 429 without Retry-After: the server's per-session window is one minute. */
export const ADMIN_RATE_LIMIT_WAIT_MS = 60_000;

/** One admin read: its data, its status and the counter whose newest request alone may land. */
interface AdminRead<T> { data: T | null; status: AdminView['status']; request: number }
const idleRead = <T>(): AdminRead<T> => ({ data: null, status: 'idle', request: 0 });

/** Uses the existing account cookie and identity; aggregates never enter persisted saves. */
export function createAdminService(d: AdminDeps) {
  let generation = 0;
  const stats = idleRead<AdminStats>(), accounts = idleRead<AdminAccounts>(), connections = idleRead<AdminConnections>(), playtest = idleRead<AdminPlaytest>(), reads = [stats, accounts, connections, playtest];
  let previousSession = d.account().session, previousKey = authKey();
  let deniedSession: AccountView['session'] | undefined;
  /** A 429 holds all admin reads until this time: refusals are shown, never retried in a loop (#1655). */
  let waitUntil = 0, waitTimer = 0;
  const now = d.now ?? Date.now, schedule = d.schedule ?? ((ms: number, fn: () => void) => { setTimeout(fn, ms); });
  const waiting = (): boolean => now() < waitUntil;
  function rateLimited(reply: AccountReply): boolean {
    if (reply.kind === 'ok' || reply.kind === 'signed-out' || reply.status !== 429) return false;
    const ms = reply.retryAfterMs ?? ADMIN_RATE_LIMIT_WAIT_MS, timer = ++waitTimer;
    waitUntil = Math.max(waitUntil, now() + ms);
    schedule(waitUntil - now(), () => {
      if (timer !== waitTimer) return;
      for (const r of reads) if (r.status === 'rate-limited') r.status = 'idle';
      d.changed();
    });
    return true;
  }
  function authKey(): string {
    const a = d.account(), s = a.session;
    return JSON.stringify([s?.accountId, s?.isAdmin, s?.csrfToken, a.busy, a.pendingConfirmation, a.pendingDeletion, a.status]);
  }
  function sync(): void {
    const session = d.account().session, key = authKey();
    if (session === previousSession && key === previousKey) return;
    if (session !== previousSession) deniedSession = undefined;
    previousSession = session; previousKey = key; generation++;
    for (const r of reads) { r.request++; r.data = null; r.status = 'idle'; }
  }
  function allowed(): boolean {
    sync(); const a = d.account();
    return d.api !== null && a.enabled && !!a.session?.isAdmin && !a.busy && !a.pendingConfirmation && !a.pendingDeletion
      && a.status !== 'error' && a.status !== 'unavailable' && a.status !== 'rate-limited' && a.status !== 'cloud-deleted'
      && deniedSession !== a.session;
  }
  const view: AdminView = {
    get allowed() { return allowed(); },
    get stats() { return allowed() ? stats.data : null; },
    get accounts() { return allowed() ? accounts.data : null; },
    get connections() { return allowed() ? connections.data : null; },
    get connectionsStatus() { return allowed() ? connections.status : 'denied'; },
    get playtest() { return allowed() ? playtest.data : null; },
    get playtestStatus() { return allowed() ? playtest.status : 'denied'; },
    get accountsStatus() { return allowed() ? accounts.status : 'denied'; },
    get status() { return allowed() ? stats.status : 'denied'; },
  };
  /** The one request lifecycle of all reads: guard, stale-drop, denial, 429, reply check. */
  async function load<T>(read: AdminRead<T>, route: { method: string; path: string; res(v: unknown): v is T }, query = '', keep = false): Promise<void> {
    if (!allowed()) { read.data = null; d.changed(); return; }
    if (waiting()) { read.status = 'rate-limited'; d.changed(); return; }
    const auth = generation, current = ++read.request;
    if (!keep) read.data = null;   // `keep`: the old data stay on the screen until the new ones are there
    read.status = 'loading'; d.changed();
    const currentRequest = () => { sync(); return auth === generation && current === read.request && allowed(); };
    try {
      const reply = await d.api!.send(route, { auth: SESSION_ONLY, query });
      if (!currentRequest()) return;
      const status = statusOf(reply);
      if (status === 401 || status === 403) {
        // Denial on one read closes all surfaces until the account is revalidated.
        deniedSession = d.account().session; generation++;
        for (const r of reads) { r.data = null; r.status = 'denied'; }
        d.changed();
        await d.refreshAccount(); sync(); return;
      }
      if (rateLimited(reply)) { read.data = null; read.status = 'rate-limited'; return; }
      const data = reply.kind === 'ok' ? reply.body : null;
      if (reply.kind !== 'ok' || !route.res(data)) throw new Error('bad reply');
      read.data = data; read.status = 'ready';
    } catch { if (currentRequest()) { read.data = null; read.status = 'error'; } }
    finally { d.changed(); }
  }
  return {
    view,
    refresh: () => load(stats, ROUTES.adminStats),
    loadAccounts: (cursor?: string) => load(accounts, ROUTES.adminAccounts, cursor === undefined ? '' : `?cursor=${encodeURIComponent(cursor)}`),
    loadConnections: () => load(connections, ROUTES.adminConnections),
    loadPlaytest: (query: PlaytestQuery) => {
      const q = new URLSearchParams({ ...query }).toString();
      // Only the next page of the same choice may stand beside the old one. Another choice clears it, also when the request must wait.
      const nextPage = query.cursor !== undefined;
      if (!nextPage) playtest.data = null;
      return load(playtest, ROUTES.adminPlaytest, q && `?${q}`, nextPage);
    },
    syncAuth() { sync(); d.changed(); },
  };
}
