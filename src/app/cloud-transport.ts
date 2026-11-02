import { KEYS } from '../storage/keys';
import type { KeyValueStore } from '../storage/kv-repository';
import type { PushResult, SyncDoc } from '../storage/sync-protocol';
import { TransportError, type SyncTransport } from '../storage/syncing-repository';

/** The device secret: created once (`POST /devices`), kept in `bv.sync.token`. */
export interface TokenSource { get(): Promise<string>; drop(): void }

async function request(f: typeof fetch, url: string, init?: RequestInit): Promise<unknown> {
  let res: Response;
  try { res = init ? await f(url, init) : await f(url); } catch (e) { throw new TransportError(String(e)); }
  if (!res.ok) throw new TransportError(`HTTP ${res.status}`, res.status);
  try { return await res.json(); } catch { throw new TransportError('bad reply', res.status); }
}

export function createTokenSource(origin: string, kv: KeyValueStore, f: typeof fetch): TokenSource {
  let inflight: Promise<string> | null = null;
  const create = async (): Promise<string> => {
    const r = await request(f, `${origin}/devices`, { method: 'POST' }) as { secret?: unknown };
    if (typeof r?.secret !== 'string' || !r.secret) throw new TransportError('bad reply');
    try { kv.set(KEYS.syncToken, r.secret); } catch { /* unstored: a new device on the next boot, the local data re-seeds */ }
    return r.secret;
  };
  return {
    get() {
      try { const stored = kv.get(KEYS.syncToken); if (stored) return Promise.resolve(stored); } catch { /* fall through to a new device */ }
      inflight ??= create().finally(() => { inflight = null; });
      return inflight;
    },
    drop() { try { kv.remove(KEYS.syncToken); } catch { /* nothing to drop */ } },
  };
}

const isArr = Array.isArray;

export function fetchTransport(origin: string, token: TokenSource, f: typeof fetch): SyncTransport {
  const call = async (path: string, init: RequestInit = {}): Promise<unknown> => {
    const secret = await token.get();
    try {
      return await request(f, `${origin}${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${secret}` } });
    } catch (e) {
      // Unknown secret: forget it, the next boot registers a new device and seeds again. No retry here, so no loop.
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
