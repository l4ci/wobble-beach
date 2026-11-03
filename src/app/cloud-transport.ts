import { KEYS } from '../storage/keys';
import type { KeyValueStore } from '../storage/kv-repository';
import type { PushResult, SyncDoc } from '../storage/sync-protocol';
import { TransportError, type SyncTransport } from '../storage/syncing-repository';

/** The device secret: created once (`POST /devices`), kept in `bv.sync.token`. */
export interface TokenSource { get(): Promise<string>; drop(): void }

const DEADLINE_MS = 15_000;

/** One request, bounded end to end (connect, headers and body): a stalled endpoint ends as a `TransportError`. */
async function request(f: typeof fetch, url: string, init: RequestInit | undefined, timeoutMs: number): Promise<unknown> {
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new TransportError('timeout')); }, timeoutMs); });
  const work = (async (): Promise<unknown> => {
    let res: Response;
    try { res = await f(url, { ...init, credentials: 'omit', signal: ctl.signal }); } catch (e) { throw new TransportError(String(e)); }
    if (!res.ok) throw new TransportError(`HTTP ${res.status}`, res.status);
    try { return await res.json(); } catch { throw new TransportError('bad reply', res.status); }
  })();
  try { return await Promise.race([work, deadline]); } finally { clearTimeout(timer); }
}

export function createTokenSource(origin: string, kv: KeyValueStore, f: typeof fetch, timeoutMs = DEADLINE_MS): TokenSource {
  let inflight: Promise<string> | null = null;
  let session: string | null = null; // the secret of this page session, even if it could not be stored
  let revoked = false; // the server rejected our secret: no new device until the next boot
  const create = async (): Promise<string> => {
    const r = await request(f, `${origin}/devices`, { method: 'POST' }, timeoutMs) as { secret?: unknown };
    if (typeof r?.secret !== 'string' || !r.secret) throw new TransportError('bad reply');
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
    drop() {
      revoked = true; session = null;
      try { kv.remove(KEYS.syncToken); } catch { /* the in-memory flag still holds for this session */ }
    },
  };
}

const isArr = Array.isArray;

export function fetchTransport(origin: string, token: TokenSource, f: typeof fetch, timeoutMs = DEADLINE_MS): SyncTransport {
  const call = async (path: string, init: RequestInit = {}): Promise<unknown> => {
    const secret = await token.get();
    try {
      return await request(f, `${origin}${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${secret}` } }, timeoutMs);
    } catch (e) {
      // Unknown secret: forget it. No new device and no retry in this session; the next boot registers one and seeds everything.
      if (e instanceof TransportError && e.status === 401) token.drop();
      throw e;
    }
  };
  return {
    async push(docs: SyncDoc[]): Promise<PushResult> {
      const r = await call('/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ docs }) }) as Partial<PushResult>;
      if (!isArr(r?.accepted) || !isArr(r.rejected)) throw new TransportError('bad reply');
      return { accepted: r.accepted, rejected: r.rejected };
    },
    async pull(since: number) {
      const r = await call(`/sync?since=${since}`) as { docs?: unknown; cursor?: unknown };
      if (!isArr(r?.docs) || typeof r.cursor !== 'number') throw new TransportError('bad reply');
      return { docs: r.docs as SyncDoc[], cursor: r.cursor };
    },
  };
}
