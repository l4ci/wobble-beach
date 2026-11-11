import { KEYS } from '../storage/keys';
import type { KeyValueStore } from '../storage/kv-repository';
import { ROUTES, UNKNOWN_DEVICE, type PushResult, type SyncDoc } from '../../packages/shared/src/protocol';
import { TransportError, type SyncTransport } from '../storage/syncing-repository';
import { requestDeadline } from './request-deadline';

/** The device secret: created once (`POST /devices`), kept in `bv.sync.token`. */
export interface TokenSource {
  get(): Promise<string>; drop(): void;
  /**
   * The server named this device unknown. True: the secret is gone and the next `get` registers a new device (allowed
   * once, then again only after a request succeeded). False: behaves like `drop`.
   */
  forget(): boolean;
  /** A request with the current secret succeeded. */
  confirm(): void;
}

const DEADLINE_MS = 15_000;

/** One request, bounded end to end (connect, headers and body): a stalled endpoint ends as a `TransportError`. */
async function request(f: typeof fetch, url: string, init: RequestInit | undefined, timeoutMs: number): Promise<unknown> {
  return requestDeadline(async signal => {
    let res: Response;
    try { res = await f(url, { ...init, credentials: 'omit', signal }); } catch (e) { throw new TransportError(String(e)); }
    if (!res.ok) {
      // The body only names the error class (`UNKNOWN_DEVICE`); it carries no secret. An older server sends a plain 401.
      const error = res.status === 401 ? ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error : undefined;
      throw new TransportError(`HTTP ${res.status}`, res.status, error === UNKNOWN_DEVICE ? UNKNOWN_DEVICE : undefined);
    }
    try { return await res.json(); } catch { throw new TransportError('bad reply', res.status); }
  }, timeoutMs, new TransportError('timeout'));
}

export function createTokenSource(origin: string, kv: KeyValueStore, f: typeof fetch, timeoutMs = DEADLINE_MS): TokenSource {
  let inflight: Promise<string> | null = null;
  let session: string | null = null; // the secret of this page session, even if it could not be stored
  let reregistrable = true; // one new device per failure: cleared by `forget`, restored by a successful request
  let revoked = false; // the server rejected our secret: no new device until the next boot
  const create = async (): Promise<string> => {
    const r = await request(f, `${origin}${ROUTES.deviceCreate.path}`, { method: ROUTES.deviceCreate.method }, timeoutMs);
    if (!ROUTES.deviceCreate.res(r)) throw new TransportError('bad reply');
    session = r.secret;
    try { kv.set(KEYS.syncToken, r.secret); } catch { /* unstored: kept for this session, a new device on the next boot */ }
    return r.secret;
  };
  return {
    get() {
      // After a 401 the sync state (seed marker, cursor, stamps) belongs to the old device. A new device now would
      // receive only the dirty documents; the next boot resets the state together with the new device.
      if (revoked) return Promise.reject(new TransportError('device unknown', 401));
      if (session) return Promise.resolve(session);
      try { const stored = kv.get(KEYS.syncToken); if (stored) return Promise.resolve(session = stored); } catch { /* fall through to a new device */ }
      inflight ??= create().finally(() => { inflight = null; });
      return inflight;
    },
    forget() {
      if (!reregistrable) { this.drop(); return false; }
      reregistrable = false; session = null;
      try { kv.remove(KEYS.syncToken); } catch { this.drop(); return false; /* the secret stays stored: no new device this session */ }
      return true;
    },
    confirm() { reregistrable = true; },
    drop() {
      revoked = true; session = null;
      try { kv.remove(KEYS.syncToken); } catch { /* the in-memory flag still holds for this session */ }
    },
  };
}

export function fetchTransport(origin: string, token: TokenSource, f: typeof fetch, timeoutMs = DEADLINE_MS): SyncTransport {
  const call = async (path: string, init: RequestInit = {}): Promise<unknown> => {
    const secret = await token.get();
    try {
      const reply = await request(f, `${origin}${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${secret}` } }, timeoutMs);
      token.confirm();
      return reply;
    } catch (e) {
      if (e instanceof TransportError && e.status === 401) {
        // The server no longer knows the device (expired unused): the sync state starts over with a new one, once, no message.
        // Any other 401 (an older server, a repeat after the new device) forgets the secret for good: the next boot registers one and seeds everything.
        if (e.code === UNKNOWN_DEVICE && token.forget()) throw e;
        token.drop();
        throw new TransportError(e.message, 401);
      }
      throw e;
    }
  };
  return {
    async push(docs: SyncDoc[]): Promise<PushResult> {
      const { syncPush: route } = ROUTES;
      const r = await call(route.path, { method: route.method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ docs }) });
      if (!route.res(r)) throw new TransportError('bad reply');
      return { accepted: r.accepted, rejected: r.rejected, invalid: r.invalid ?? [] };
    },
    async pull(since: number) {
      const r = await call(`${ROUTES.syncPull.path}?since=${since}`);
      if (!ROUTES.syncPull.res(r)) throw new TransportError('bad reply');
      return { docs: r.docs, cursor: r.cursor };
    },
  };
}
