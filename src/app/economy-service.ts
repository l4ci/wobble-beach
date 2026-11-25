import { ROUTES, routePath } from '@wobble/shared/protocol';
import { readEconomyCache, writeEconomyCache, type EconomyEntry } from '../storage/account-economy';
import type { KeyValueStore } from '../storage/kv-repository';
import { requestDeadline } from './request-deadline';

/** The server's economy of one profile (#1346 T4): what the ledger booked. `owned`: the items bought from the server. */
export type EconomyView = EconomyEntry;
/** What the screens show: the booked numbers, and the gold estimate of results that wait for the server. */
export interface EconomyShown { gold: number; xp: number; pending: number }
export interface EconomyService {
  /** The cached live view of the signed-in account's profile; null when signed out or nothing cached (the switch is off). */
  view(profileId: string): EconomyView | null;
  live(profileId: string): boolean;
  shown(profileId: string): EconomyShown | null;
  /** Reads the route and updates the cache. Never rejects. */
  refresh(profileId: string): Promise<void>;
}
export interface EconomyDeps {
  kv: KeyValueStore;
  /** Account API origin; null when no account API is configured. */
  origin: string | null;
  fetch: typeof fetch;
  deviceToken(): string | null;
  session(): { accountId: string; csrfToken: string } | null;
  /** The cache changed: screens that show a number re-render. */
  changed(): void;
  /** Gold estimate of the results of this profile that wait for the server. */
  pending(profileId: string): number;
}

export const ECONOMY_DEADLINE_MS = 10_000;

/** The `error` of a refusal body; null when the body is not JSON or has none. */
async function errorOf(res: Response): Promise<string | null> {
  try {
    const body: unknown = await res.json();
    return typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string' ? (body as { error: string }).error : null;
  } catch {
    return null;
  }
}

/** `gone`: the server does not hold this profile (not pushed yet, or deleted): only its entry goes. `off`: the switch or the routes are off. */
type Outcome = { kind: 'live'; entry: EconomyEntry } | { kind: 'gone' } | { kind: 'off' } | { kind: 'keep' };

/**
 * The live economy of the signed-in account, device-local (`bv.economy.v1`, never synced). `live: false` or a 404 without the
 * route (`MATCH_VERIFY` off) drop the account's whole cache (no number survives a switch back). An `unknown-profile` 404 drops
 * only that profile: the others stay live, so none of them plays on local gold while the server books its tickets too. A network
 * error, a timeout, 5xx, 401 or an invalid reply keep the cache as it is.
 */
export function createEconomyService(deps: EconomyDeps): EconomyService {
  const view = (profileId: string): EconomyView | null => {
    const session = deps.session();
    if (!session) return null;
    const e = readEconomyCache(deps.kv).accounts[session.accountId]?.[profileId];
    return e ? { ...e, owned: [...e.owned] } : null;
  };
  async function read(origin: string, device: string, profileId: string): Promise<Outcome> {
    try {
      return await requestDeadline<Outcome>(async signal => {
        const route = ROUTES.accountEconomy;
        const res = await deps.fetch(`${origin}${routePath(route.path, { profileId })}`, {
          method: route.method, credentials: 'same-origin', cache: 'no-store', signal, headers: { Authorization: `Bearer ${device}` },
        });
        if (res.status === 404) return (await errorOf(res)) === 'unknown-profile' ? { kind: 'gone' } : { kind: 'off' };
        if (!res.ok) return { kind: 'keep' };
        const body: unknown = await res.json();
        if (!route.res(body)) return { kind: 'keep' };
        return body.live ? { kind: 'live', entry: { gold: body.gold, xp: body.xp, owned: body.owned, revision: body.revision } } : { kind: 'off' };
      }, ECONOMY_DEADLINE_MS);
    } catch {
      return { kind: 'keep' };
    }
  }
  return {
    view,
    live: profileId => view(profileId) !== null,
    shown(profileId) {
      const v = view(profileId);
      return v ? { gold: v.gold, xp: v.xp, pending: deps.pending(profileId) } : null;
    },
    async refresh(profileId) {
      const session = deps.session(), device = deps.deviceToken();
      if (deps.origin === null || !session || !device) return;
      const out = await read(deps.origin, device, profileId);
      if (out.kind === 'keep') return;
      // The session may have changed while the request ran: the answer belongs to the account that asked.
      const cache = readEconomyCache(deps.kv);
      if (out.kind === 'off') {
        if (!(session.accountId in cache.accounts)) return;
        delete cache.accounts[session.accountId];
      } else if (out.kind === 'gone') {
        const mine = cache.accounts[session.accountId];
        if (!mine || !(profileId in mine)) return;
        delete mine[profileId];
      } else {
        const mine = cache.accounts[session.accountId] ?? (cache.accounts[session.accountId] = {});
        const old = mine[profileId];
        if (old && JSON.stringify(old) === JSON.stringify(out.entry)) return;
        mine[profileId] = out.entry;
      }
      writeEconomyCache(deps.kv, cache);
      deps.changed();
    },
  };
}
