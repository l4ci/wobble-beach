import { memoryWorld } from '../../../packages/server/src/memory-world';
import { afterEach } from 'vitest';
import { ROUTES, routePath, type MatchTicket } from '@wobble/shared/protocol';
import { buildApp, type AppDeps } from '../../../packages/server/src/app';
import { testApp } from '../../../packages/server/test/test-app';
import { memoryLedgerStore } from '../../../packages/server/src/ledger';
import { DECLARED, authDeps, fixtureOf, login, matchMs, origin, request, submissionOf, type Account } from '../../../packages/server/test/match-http';
import { heldAccount } from '../../../packages/server/test/economy-rig';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { createTicketClient, type TicketClient } from '../../../src/app/online/match-ticket';
import { createAccountRequests } from '../../../src/app/account-request';
import { ECONOMY_DEADLINE_MS } from '../../../src/app/economy-service';
import { COSMETIC_SETS, SET_DISCOUNT_PERCENT } from '../../../src/data/cosmetic-sets';
import { catalogueVersionOf, saleCatalogue } from '../../../src/profile/shop';

/** The server of #1346 on the memory store with a ledger, plus the fetch and ticket client a browser would hold. */
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

export const ORIGIN = 'https://wobble-beach.gg';
type App = Awaited<ReturnType<typeof buildApp>>;
export type Held = Account & { id: string };

/** `fetch` over `app.inject`, as the browser sends it: same-origin cookie and `Origin`. `fail` makes the call a network error. */
export const fetchVia = (app: App, a: Account, hook?: { fail?(url: string, method: string): 'before' | 'after' | null }): typeof fetch => (async (input: string | URL | Request, init: RequestInit = {}) => {
  const u = new URL(String(input)), method = init.method ?? 'GET';
  const fault = hook?.fail?.(u.pathname, method) ?? null;
  if (fault === 'before') throw new TypeError('network');
  const res = await app.inject({
    method: method as 'GET', url: u.pathname + u.search,
    headers: { ...(init.headers as Record<string, string>), cookie: a.cookie, origin },
    ...(init.body ? { payload: String(init.body) } : {}),
  });
  if (fault === 'after') throw new TypeError('network');
  const headers = new Headers();
  for (const [k, v] of Object.entries(res.headers)) if (typeof v === 'string') headers.set(k, v);
  return new Response(res.statusCode === 204 ? null : res.body, { status: res.statusCode, headers });
}) as typeof fetch;

/** The catalogue version of an older bundle (#1949): its sale table lacks the first item sold today. */
export const OLD_CATALOGUE_VERSION = catalogueVersionOf({ items: saleCatalogue().slice(1), sets: COSMETIC_SETS, setDiscountPercent: SET_DISCOUNT_PERCENT });

/** `f` as a browser on the older bundle sends it: every purchase names `OLD_CATALOGUE_VERSION` as its quote. */
export const oldBundle = (f: typeof fetch): typeof fetch => ((input: string | URL | Request, init: RequestInit = {}) => {
  const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : null;
  const quoted = typeof body === 'object' && body !== null && 'quoteVersion' in body;
  return f(input, quoted ? { ...init, body: JSON.stringify({ ...body, quoteVersion: OLD_CATALOGUE_VERSION }) } : init);
}) as typeof fetch;

/** The signed-in request of the economy: the same adapter the wiring builds, with its deadline. `a` null: signed out. */
export const economyApi = (f: typeof fetch, a: Held | null, over: { timeoutMs?: number; device?: string | null } = {}) => createAccountRequests({
  origin: ORIGIN, fetch: f, timeoutMs: over.timeoutMs ?? ECONOMY_DEADLINE_MS,
  identity: () => (a ? { csrfToken: a.headers['x-csrf-token']! } : null), deviceToken: () => (over.device === undefined ? a?.bearer ?? null : over.device),
});

export async function economyRig(opts: { economyLive: boolean; matches?: boolean; startAt?: number; openLater?: boolean }) {
  let now = opts.startAt ?? 10_000_000;
  const ledger = memoryLedgerStore(), { store, auth: authStore } = memoryWorld(() => now, ledger, {}, opts);
  const auth = authDeps(authStore, () => now);
  // Live is the env AND an open epoch (#1347 T1): the boot opens it before any account exists, so every profile reads fresh.
  // `openLater`: the caller opens it (`store.cutover.open`) once its saves are stored, as the production switch did (#1549).
  if (opts.economyLive && !opts.openLater) await store.cutover.open(now);
  const app = await testApp({ store, ...auth.deps, matches: { enabled: opts.matches ?? true, newSeed: () => fixtureOf('bot-hard-win').seed, sweepMs: 0 } } as AppDeps);
  closers.push(() => app.close());
  const account = (name: string, ...ids: string[]): Promise<Held> => heldAccount(app, store, auth.token, name, ids, now);
  const client = (a: Held, f: typeof fetch = fetchVia(app, a)): TicketClient =>
    createTicketClient({ api: createAccountRequests({ origin: ORIGIN, fetch: f, identity: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }), deviceToken: () => a.bearer }) });
  /** A bot ticket of `profileId` and the log of the recorded `bot-hard-win` match: what the client queues when it cannot upload. */
  async function ticketAndLog(a: Held, profileId: string, name = 'bot-hard-win') {
    const fx = fixtureOf(name);
    const res = await app.inject({ method: 'POST', url: ROUTES.matchTicket.path, headers: { ...a.headers, 'content-type': 'application/json' }, payload: { ...request(fx), profileId, declared: DECLARED } });
    const ticket = res.json() as MatchTicket;
    // a local log counts from its start mark (#2706), bounded by the wall time since it (#1497)
    await app.inject({ method: 'POST', url: routePath(ROUTES.matchStart.path, { id: ticket.id }), headers: { ...a.headers, 'content-type': 'application/json' }, payload: {} });
    now += matchMs(fx);
    return { ticket, submission: submissionOf(fx), fx, version: CANONICAL_VERSION };
  }
  const ledgerRows = async (a: Held) => (await store.ledger.entries(a.id));
  const economyUrl = (id: string) => routePath(ROUTES.accountEconomy.path, { profileId: id });
  /** A signed-in account with no stored documents: the caller selects its own collection. */
  const signIn = (name: string) => login(app, store, auth.token, name);
  return { app, store, ledger, signIn, now: () => now, advance: (ms: number) => { now += ms; }, account, client, ticketAndLog, ledgerRows, economyUrl };
}
