import type { AccountSession, AccountView, AccountActions } from '../ui/context';

/** Capture once, before any request. The secret stays in memory until an explicit confirmation. */
export function takeAccountToken(page: Pick<Location, 'href'>, history: Pick<History, 'replaceState'>): string | null {
  const url = new URL(page.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  if (!hash.has('account-token')) return null;
  const token = hash.get('account-token');
  hash.delete('account-token');
  url.hash = hash.toString();
  history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  return token || null;
}

/** Account cookies must stay on the page's origin, including when configuration contains a full URL. */
export function accountApiOrigin(config: string | undefined, pageOrigin: string): string | null {
  if (!config?.trim()) return null;
  try {
    const url = new URL(config, pageOrigin);
    return url.origin === pageOrigin && !url.search && !url.hash && !url.username && !url.password
      ? url.pathname.replace(/\/$/, '') : null;
  } catch { return null; }
}

interface AccountDeps {
  origin: string | null;
  fetch: typeof fetch;
  token?: string | null;
  changed(): void;
  timeoutMs?: number;
}
export interface AccountService extends AccountActions {
  readonly view: AccountView;
  /** Called by URL intake only; receiving a link never confirms it. */
  receiveToken(token: string): void;
}

function sessionOf(value: unknown): AccountSession {
  if (!value || typeof value !== 'object') throw new Error('bad reply');
  const v = value as Record<string, unknown>;
  if (typeof v.accountId !== 'string' || !v.accountId || typeof v.isAdmin !== 'boolean' || typeof v.csrfToken !== 'string' || !v.csrfToken) throw new Error('bad reply');
  return { accountId: v.accountId, isAdmin: v.isAdmin, csrfToken: v.csrfToken };
}

/** Identity only: this service has no repository or device-token dependency. */
export function createAccountService(d: AccountDeps): AccountService {
  let token = d.token ?? null;
  let session: AccountSession | null = null;
  let status: AccountView['status'] = d.origin === null ? 'unavailable' : 'idle';
  let busy = false;
  const view: AccountView = {
    get enabled() { return d.origin !== null; }, get session() { return session; },
    get pendingConfirmation() { return !!token; }, get status() { return status; }, get busy() { return busy; },
  };
  async function run(kind: 'refresh' | 'login' | 'confirm' | 'logout', email?: string): Promise<void> {
    if (busy || d.origin === null || (kind === 'confirm' && !token) || (kind === 'logout' && !session)) return;
    const confirmingToken = token;
    busy = true; status = 'idle'; d.changed();
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const headers: Record<string, string> = {};
      if (kind === 'login' || kind === 'confirm') headers['Content-Type'] = 'application/json';
      if (kind === 'confirm') headers['X-Wobble-Confirm'] = '1';
      if (kind === 'logout') headers['X-CSRF-Token'] = session!.csrfToken;
      // Bound both headers and response parsing; failed logout never pretends the cookie was revoked.
      const work = async (): Promise<{ res: Response; data: unknown }> => {
        const res = await d.fetch(`${d.origin}/account${kind === 'refresh' ? '' : `/${kind}`}`, {
          method: kind === 'refresh' ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal: ctl.signal,
          headers, ...(kind === 'login' ? { body: JSON.stringify({ email }) } : kind === 'confirm' ? { body: JSON.stringify({ token: confirmingToken }) } : {}),
        });
        const data: unknown = res.ok && (kind === 'refresh' || kind === 'confirm' || kind === 'login') ? await res.json() : null;
        return { res, data };
      };
      const { res, data } = await Promise.race([work(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => { ctl.abort(); reject(new Error('timeout')); }, d.timeoutMs ?? 15_000);
      })]);
      if (res.status === 401) { session = null; status = kind === 'refresh' ? 'idle' : 'error'; }
      else if (res.status === 429) status = 'rate-limited';
      else if (res.status === 503) status = 'unavailable';
      else if (!res.ok) throw new Error('request failed');
      else if (kind === 'logout') { if (res.status !== 204) throw new Error('bad reply'); session = null; }
      else if (kind === 'login') {
        if (res.status !== 202 || (data as { status?: unknown })?.status !== 'sent') throw new Error('bad reply');
        status = 'sent';
      } else { session = sessionOf(data); if (kind === 'confirm' && token === confirmingToken) token = null; }
    } catch { status = 'error'; }
    finally { clearTimeout(timer); busy = false; d.changed(); }
  }
  return { view, receiveToken(next) {
    if (!next || d.origin === null) return;
    token = next; status = 'idle'; d.changed();
  }, refresh: () => run('refresh'), requestLink: email => run('login', email.trim()), confirm: () => run('confirm'), logout: () => run('logout') };
}
