import { CLOUDFLARE_REUSE_SECONDS, CLOUDFLARE_SPARES, CLOUDFLARE_TTL_SECONDS, type CloudflareTurnKey } from './config';

/** Where Cloudflare hands out relay access: https://developers.cloudflare.com/realtime/turn/generate-credentials/ */
const API = 'https://rtc.live.cloudflare.com';
/** A call runs beside the matches, so it may take longer than anyone waits for it. */
const CALL_TIMEOUT_MS = 3_000;
/** The longest a player's request waits for a call; the client connects without a relay after 2 s. */
const WAIT_MS = 500;
/** After a failure: no new call for this long, and nobody waits. */
const RETRY_MS = 30_000;
/** Calls at the same time, however many players wait. */
const CALLS_MAX = 8;

/** Failed revocations in a row until the log says so, once. */
const REVOKE_FAILURES_LOGGED = 3;

export interface RelayAccess { username: string; credential: string; expiresAt: number }

const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
const listOf = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
/** Username and credential of the one TURN entry in Cloudflare's answer; undefined for any other shape. Its addresses are not used: the server names its own choice. */
function readAccess(body: unknown): Pick<RelayAccess, 'username' | 'credential'> | undefined {
  const servers = listOf((body as { iceServers?: unknown } | null)?.iceServers) as ({ urls?: unknown; username?: unknown; credential?: unknown } | null)[];
  const turn = servers.filter(s => listOf(s?.urls).some(u => /^turns?:/i.test(String(u))));
  const { username, credential } = turn[0] ?? {};
  return turn.length === 1 && text(username) && text(credential) ? { username, credential } : undefined;
}

/**
 * Relay access from Cloudflare (#3004). A few are always ready while anyone is in a room, so a match that starts takes one without a
 * call. Cloudflare learns only the lifetime; which player holds an access stays in `turn-credentials.ts`. The log gets a state and a
 * reason, never the key, an access or Cloudflare's text.
 */
export function createCloudflareAccess({ keyId, keySecret, endpoint = API }: CloudflareTurnKey, now: () => number) {
  const spares: RelayAccess[] = [];
  const waiting: (() => void)[] = [];
  const revoking = new Map<string, { expiresAt: number; busy: boolean }>();
  let revokeFailures = 0;
  let calls = 0, failedAt = 0, state: 'starting' | 'ok' | 'failing' = 'starting';

  const report = (next: 'ok' | 'failing', reason?: string) => {
    if (state === next) return;
    if (next === 'failing') console.error(JSON.stringify({ event: 'relay-access', state: next, reason }));
    else if (state === 'failing') console.info(JSON.stringify({ event: 'relay-access', state: next }));
    state = next;
  };
  const post = (path: string, body?: object) => fetch(`${endpoint}/v1/turn/keys/${keyId}/credentials/${path}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    headers: { authorization: `Bearer ${keySecret}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  /** One access, or the reason there is none. */
  async function mint(): Promise<RelayAccess | string> {
    const expiresAt = now() + CLOUDFLARE_TTL_SECONDS * 1000;   // from before the call: never later than Cloudflare's own
    try {
      const res = await post('generate-ice-servers', { ttl: CLOUDFLARE_TTL_SECONDS });
      if (res.status !== 201) { await res.body?.cancel(); return `http-${res.status}`; }
      const access = readAccess(await res.json().catch((e: unknown) => { if (e instanceof SyntaxError) return null; throw e; }));
      return access ? { ...access, expiresAt } : 'answer';
    } catch (e) { return e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'network'; }
  }
  async function call(): Promise<void> {
    calls++;
    const got = await mint();
    calls--;
    if (typeof got === 'string') {
      failedAt = now();
      report('failing', got);
      for (const go of waiting.splice(0)) go();
      return;
    }
    report('ok');
    if (fresh(got)) { spares.push(got); waiting.shift()?.(); }
    refill();
  }
  const fresh = (a: RelayAccess) => a.expiresAt - now() >= CLOUDFLARE_REUSE_SECONDS * 1000;
  function refill(): void {
    if (!keyId || !keySecret) { report('failing', 'no-key'); return; }
    spares.splice(0, spares.length, ...spares.filter(fresh));
    if (state === 'failing' && (calls > 0 || now() - failedAt < RETRY_MS)) return;
    const wanted = state === 'failing' ? 1 : Math.min(CLOUDFLARE_SPARES + waiting.length - spares.length, CALLS_MAX);
    while (calls < wanted) void call();
  }
  refill();   // also shows at the start whether the key works

  return {
    state: () => state,
    refill,
    /** An access nobody holds yet, with at least `CLOUDFLARE_REUSE_SECONDS` left. */
    take(): RelayAccess | undefined {
      const at = spares.findIndex(fresh);
      const taken = at < 0 ? undefined : spares.splice(at, 1)[0];
      refill();
      return taken;
    },
    /** Runs `then` once: now, unless an access is on its way; then when it is there, and after `WAIT_MS` at the latest. */
    whenReady(then: () => void): void {
      if (spares.some(fresh) || state === 'failing') { then(); return; }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const go = () => { clearTimeout(timer); then(); };
      waiting.push(go);
      timer = setTimeout(() => { const at = waiting.indexOf(go); if (at >= 0) { waiting.splice(at, 1); go(); } }, WAIT_MS);
      refill();
    },
    /** Ends an access at Cloudflare before it runs out. */
    revoke({ username, expiresAt }: Pick<RelayAccess, 'username' | 'expiresAt'>): void { if (!revoking.has(username)) revoking.set(username, { expiresAt, busy: false }); },
    /** From the room sweep: sends open revocations again until Cloudflare takes them, and tries again after a failure. */
    tick(): void {
      if (state === 'failing') refill();
      for (const [username, entry] of revoking) {
        if (entry.expiresAt <= now()) { revoking.delete(username); continue; }
        if (entry.busy) continue;
        entry.busy = true;
        post(`${encodeURIComponent(username)}/revoke`).then(async res => {
          await res.body?.cancel();
          if (!res.ok && res.status !== 404) throw new Error('not revoked');
          revoking.delete(username);
          revokeFailures = 0;
        }).catch(() => {
          entry.busy = false;
          if (++revokeFailures === REVOKE_FAILURES_LOGGED) console.error(JSON.stringify({ event: 'relay-access', state: 'not-ended' }));
        });
      }
    },
  };
}
export type CloudflareAccess = ReturnType<typeof createCloudflareAccess>;
