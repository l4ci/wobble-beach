import type { AdminAccounts, AdminPlaytest, AdminPlaytestNumbers, AdminStats } from '@wobble/shared';
import { ROUTES, type AdminConnections, type AdminFeedbackMessages, type AdminFeedbackRatings, type FeedbackKind, type PlaytestSet } from '@wobble/shared/protocol';
import type { AccountView } from '../ui/contracts/account';
import type { AdminView, PlaytestQuery, PlaytestSave } from '../ui/contracts/admin';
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
  const stats = idleRead<AdminStats>(), accounts = idleRead<AdminAccounts>(), connections = idleRead<AdminConnections>(), playtest = idleRead<AdminPlaytest>(), numbers = idleRead<AdminPlaytestNumbers>(), ratings = idleRead<AdminFeedbackRatings>();
  const messages = { feedback: idleRead<AdminFeedbackMessages>(), bug: idleRead<AdminFeedbackMessages>() };
  const reads = [stats, accounts, connections, playtest, numbers, ratings, messages.feedback, messages.bug];
  let saving = false, replayRequest = 0;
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
    get playtestNumbers() { return allowed() ? numbers.data : null; },
    get playtestNumbersStatus() { return allowed() ? numbers.status : 'denied'; },
    get feedbackRatings() { return allowed() ? ratings.data : null; },
    get feedbackRatingsStatus() { return allowed() ? ratings.status : 'denied'; },
    get feedback() { return allowed() ? messages.feedback.data : null; },
    get feedbackStatus() { return allowed() ? messages.feedback.status : 'denied'; },
    get bugs() { return allowed() ? messages.bug.data : null; },
    get bugsStatus() { return allowed() ? messages.bug.status : 'denied'; },
    get accountsStatus() { return allowed() ? accounts.status : 'denied'; },
    get status() { return allowed() ? stats.status : 'denied'; },
  };
  /** Denial on one request closes all surfaces until the account is revalidated. */
  async function deny(): Promise<void> {
    deniedSession = d.account().session; generation++;
    for (const r of reads) { r.data = null; r.status = 'denied'; }
    d.changed();
    await d.refreshAccount(); sync();
  }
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
        await deny(); return;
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
      const q = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString();
      // Only the next page of the same choice may stand beside the old one. Another choice clears it, also when the request must wait.
      const nextPage = query.cursor !== undefined;
      if (!nextPage) playtest.data = null;
      return load(playtest, ROUTES.adminPlaytest, q && `?${q}`, nextPage);
    },
    loadPlaytestNumbers: () => load(numbers, ROUTES.adminPlaytestNumbers, '', true),
    loadFeedbackRatings: () => load(ratings, ROUTES.adminFeedbackRatings, '', true),
    loadFeedback: (kind: FeedbackKind, cursor?: string) => {
      const route = ROUTES.adminFeedbackMessages, res = (v: unknown): v is AdminFeedbackMessages => route.res(v) && v.kind === kind;
      return load(messages[kind], { ...route, res }, `?${new URLSearchParams({ kind, ...(cursor === undefined ? {} : { cursor }) }).toString()}`, true);
    },
    /** The replay of a bug report as it was sent, unchecked. Only the newest request may answer; `stale` for the others. */
    async loadFeedbackReplay(id: string): Promise<{ doc: unknown } | 'gone' | 'failed' | 'rate-limited' | 'stale'> {
      if (!allowed()) return 'stale';
      if (waiting()) return 'rate-limited';
      const auth = generation, current = ++replayRequest;
      try {
        const reply = await d.api!.send(ROUTES.adminFeedbackReplay, { auth: SESSION_ONLY, params: { id } });
        sync();
        if (auth !== generation || current !== replayRequest || !allowed()) return 'stale';
        const status = statusOf(reply);
        if (status === 401 || status === 403) { await deny(); return 'stale'; }
        if (rateLimited(reply)) return 'rate-limited';
        return reply.kind === 'ok' ? { doc: reply.body } : status === 404 ? 'gone' : 'failed';
      } catch { return 'failed'; }
    },
    /** Makes these numbers active for every new playtest match (#3065). `from`: the set the admin changed. A failed save leaves the page as it is. */
    async savePlaytestNumbers(next: PlaytestSet['numbers'], from: number): Promise<PlaytestSave> {
      if (saving || !allowed()) return 'failed';
      if (waiting()) return 'rate-limited';
      const auth = generation;
      saving = true;
      try {
        const reply = await d.api!.send(ROUTES.adminPlaytestNumbersWrite, { auth: SESSION_ONLY, body: { numbers: next, from } });
        sync();
        if (auth !== generation || !allowed()) return 'failed';
        const status = statusOf(reply);
        if (status === 401 || status === 403) { await deny(); return 'failed'; }
        if (status === 409) return 'conflict';
        if (status === 429) return 'rate-limited';   // the limit of changes alone: the reads go on
        if (reply.kind !== 'ok' || !ROUTES.adminPlaytestNumbersWrite.res(reply.body)) return 'failed';
        numbers.request++; numbers.data = reply.body; numbers.status = 'ready';
        return 'saved';
      } catch { return 'failed'; }
      finally { saving = false; d.changed(); }
    },
    syncAuth() { sync(); d.changed(); },
  };
}
