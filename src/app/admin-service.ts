import type { AdminStats } from '../../packages/shared';
import type { AccountView, AdminView } from '../ui/context';

interface AdminDeps {
  origin: string | null;
  fetch: typeof fetch;
  account(): AccountView;
  refreshAccount(): Promise<void>;
  changed(): void;
  timeoutMs?: number;
}

/** Uses the existing account cookie and identity; aggregates never enter persisted saves. */
export function createAdminService(d: AdminDeps) {
  let generation = 0, request = 0, stats: AdminStats | null = null;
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
    stats = null; status = 'idle';
  }
  function allowed(): boolean {
    sync(); const a = d.account();
    return d.origin !== null && a.enabled && !!a.session?.isAdmin && !a.busy && !a.pendingConfirmation && !a.pendingDeletion
      && a.status !== 'error' && a.status !== 'unavailable' && a.status !== 'rate-limited' && a.status !== 'cloud-deleted'
      && deniedSession !== a.session;
  }
  const view: AdminView = {
    get allowed() { return allowed(); },
    get stats() { return allowed() ? stats : null; },
    get status() { return allowed() ? status : 'denied'; },
  };
  async function refresh(): Promise<void> {
    if (!allowed()) { stats = null; d.changed(); return; }
    const auth = generation, current = ++request;
    stats = null; status = 'loading'; d.changed();
    const ctl = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    const currentRequest = () => { sync(); return auth === generation && current === request && allowed(); };
    try {
      const work = async () => {
        const res = await d.fetch(`${d.origin}/admin/stats`, { method: 'GET', credentials: 'same-origin', cache: 'no-store', signal: ctl.signal });
        return { res, data: res.ok ? await res.json() as AdminStats : null };
      };
      const { res, data } = await Promise.race([work(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => { ctl.abort(); reject(new Error('timeout')); }, d.timeoutMs ?? 15_000);
      })]);
      if (!currentRequest()) return;
      if (res.status === 401 || res.status === 403) {
        deniedSession = d.account().session; stats = null; status = 'denied'; generation++; d.changed();
        await d.refreshAccount(); sync(); return;
      }
      if (!res.ok || !data || typeof data.asOf !== 'string' || !data.accounts || !data.devices || !data.storage) throw new Error('bad reply');
      stats = data; status = 'ready';
    } catch { if (currentRequest()) { stats = null; status = 'error'; } }
    finally { clearTimeout(timer); d.changed(); }
  }
  return { view, refresh, syncAuth() { sync(); d.changed(); } };
}
