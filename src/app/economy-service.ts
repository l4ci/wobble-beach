import { ROUTES } from '@wobble/shared/protocol';
import { CATALOGUE_VERSION } from '@wobble/shared/match';
import { readEconomyCache, readEconomyCommands, writeEconomyCache, writeEconomyCommands, type EconomyEntry, type PendingCommand } from '../storage/account-economy';
import type { KeyValueStore } from '../storage/kv-repository';
import { parseQuestState } from '../storage/quest-codec';
import { calendarAt } from '../profile/quest-calendar';
import type { QuestState } from '../config/quests';
import type { AccountRequests } from './account-request';
import { createEconomyVisits } from './economy-visits';
import { economyCommand, type EconomyCommand, type CommandReply } from './economy-commands';

export type { EconomyCommand, CommandReply } from './economy-commands';

/** The server's economy of one profile (#1346 T4): what the ledger booked. `owned`: the items bought from the server. */
export type EconomyView = EconomyEntry;
/** What the screens show: the booked numbers, and the gold estimate of results that wait for the server. */
export interface EconomyShown { gold: number; xp: number; pending: number }
export interface EconomyService {
  /** The cached live view of the signed-in account's profile; null when signed out or nothing cached (the switch is off). */
  view(profileId: string): EconomyView | null;
  /** Confirmed live: a read of the signed-in account answered `live: true` for this profile. Queue, notices and the ticket wait read this. */
  live(profileId: string): boolean;
  /**
   * The award guard (#1347 T9): confirmed live, or signed in with no economy answer of the account yet. The settlement then pays
   * nothing locally until a read answers. Never true for a guest.
   */
  guarded(profileId: string): boolean;
  /**
   * An account is signed in on this device, whatever its economy answered, or its save is here with the session not confirmed
   * (#2520): rewards only the server books are never paid here (#1725).
   */
  signedIn(): boolean;
  /** The id of the signed-in account; null without a confirmed session. */
  account(): string | null;
  shown(profileId: string): EconomyShown | null;
  /** Reads the route and updates the cache. Never rejects. */
  refresh(profileId: string): Promise<void>;
  /**
   * An intentional activation of the profile (#1549): when the server may own its economy (`guarded`) and a connection is there,
   * sends the W01 visit event, so the server draws a new period at the moment the client does, then reads the economy (and with it
   * the server's quests). Otherwise only the read. Never rejects.
   */
  visit(profileId: string): Promise<void>;
  /**
   * A match of this profile settled on the server (#1548): reads the economy again when the server may own its numbers (`guarded`),
   * so the shown gold and XP follow without a reload. Switch off or a guest: nothing is sent. Never rejects.
   */
  settled(profileId: string): void;
  /** No connection: the browser says so, or the last economy request ended in a network error or past the deadline. */
  offline(): boolean;
  /** This device holds an account's save and its session is not confirmed (#2520): the server may own the numbers, nothing is paid here. */
  unconfirmed(): boolean;
  /** `local`: the client owns the numbers; `live`: the server does; `offline`: the server does and cannot be reached. */
  mode(profileId: string): EconomyMode;
  /**
   * The quests the player sees (#1549). `undefined` while the client owns them (`local`: switch off, a guest) or the server sent
   * no quests (an older server). Else the server's quest state from the last read, also offline; null before the first read
   * answers or when the server has drawn none.
   */
  quests(profileId: string): QuestState | null | undefined;
  /** A command of this profile is on its way. */
  busy(profileId: string): boolean;
  /** One shop or claim command. Never rejects; sends nothing while offline or busy. */
  command(cmd: EconomyCommand): Promise<CommandResult>;
}
export type EconomyMode = 'local' | 'live' | 'offline';
/** `refused`: the server said no, with its `error` (`version` of a stale quote, `missing` gold of a short one). `offline`: not sent, or lost on the way: the same command may be sent again. `failed`: not booked, no news why. */
export type CommandResult =
  | { kind: 'ok'; reply: CommandReply }
  | { kind: 'refused'; error: string; version?: number; missing?: number; level?: number }
  | { kind: 'offline' } | { kind: 'failed' } | { kind: 'busy' };
export interface EconomyDeps {
  kv: KeyValueStore;
  /** The signed-in request, with the economy deadline (`ECONOMY_DEADLINE_MS`). */
  api: AccountRequests;
  /** `navigator.onLine`: false means nothing is sent. */
  online(): boolean;
  /** A fresh request id: `[A-Za-z0-9_-]`, at most 64 characters. */
  newRequestId(): string;
  /** Runs `fn` once after `ms`: the re-read that ends offline by itself (`OFFLINE_RETRY_MS`). Absent: no timer, only the next read. */
  schedule?(ms: number, fn: () => void): void;
  /** The clock and zone of the visit's day (#1549); default the browser's. Seams for the tests. */
  now?(): number;
  zone?(): string;
  session(): { accountId: string; csrfToken: string } | null;
  /**
   * The device holds an account's save and the last finished identity read got no answer (#2520: 429, 503, network). False
   * while the first read is pending, so a normal boot stays as before; false after any answer, a 401 included.
   */
  unconfirmed?(): boolean;
  /** The cache changed: screens that show a number re-render. */
  changed(): void;
  /** Gold estimate of the results of this profile that wait for the server. */
  pending(profileId: string): number;
}

export const ECONOMY_DEADLINE_MS = 10_000;
/** While offline after a network error, the economy is read again after these delays; the last one repeats until an answer comes. */
export const OFFLINE_RETRY_MS = [5_000, 15_000, 30_000, 60_000] as const;
/**
 * How long a stored answer that left the account without a live profile (`live: false`) is trusted by a later page load (#2531):
 * long enough for a reload or a short gap in the connection, short enough that a device which saw the economy closed (before the
 * switch, or during a failed opening) does not award locally for long after it opened. An answer of this page load always counts.
 */
export const OFF_TRUST_MS = 10 * 60_000;
/** `gone`: the server does not hold this profile (not pushed yet, or deleted): only its entry goes. `off`: the switch or the routes are off. */
/** `keep` with `failed`: no answer came (429, 5xx, network, an invalid reply); a 401 or an unsent read is no failed read (#2520 rule). */
type Outcome = { kind: 'live'; entry: EconomyEntry } | { kind: 'gone' } | { kind: 'off' } | { kind: 'keep'; failed: boolean };

/**
 * The live economy of the signed-in account, device-local (`bv.economy.v1`, never synced). `live: false` or a 404 without the
 * route (`MATCH_VERIFY` off) drop the account's whole cache (no number survives a switch back). An `unknown-profile` 404 drops
 * only that profile: the others stay live, so none of them plays on local gold while the server books its tickets too. A network
 * error, a timeout, 5xx, 401 or an invalid reply keep the cache as it is. An account left without a live profile is a known
 * answer only for this page load, or for `OFF_TRUST_MS` after it was stored (#2531); older, the device waits for a read again.
 */
export function createEconomyService(deps: EconomyDeps): EconomyService {
  const view = (profileId: string): EconomyView | null => {
    const session = deps.session();
    if (!session) return null;
    const e = readEconomyCache(deps.kv).accounts[session.accountId]?.[profileId];
    return e ? { ...e, owned: [...e.owned] } : null;
  };
  let failedNetwork = false;
  /** A read could not be sent at all: this device holds no secret for the signed-in account, so no answer can come. */
  let unreadable = false;
  const inFlight = new Set<string>();
  /** Accounts whose economy answered in this page load, or whose stored answer was fresh when this page load first asked. */
  const answered = new Set<string>();
  /**
   * The session whose last economy read got no answer (429, 5xx, network, an invalid reply); null after an answer (a 401 is one) or an
   * unsent read. Keyed like an identity change (account and CSRF token), so a sign-out and a new sign-in start without the indicator (#2520 rule).
   */
  let failedFor: string | null = null;
  const sessionKey = (s: { accountId: string; csrfToken: string } | null): string | null => (s ? `${s.accountId}:${s.csrfToken}` : null);
  /**
   * No economy read and no visit before this time: the last refusal's Retry-After, on every path (the retry timer and the wakes:
   * `online`, a visible tab, an activation), as in `identity-retry.ts`. Kept across sessions: the cap is per IP.
   */
  let notBefore = 0;
  const held = (): boolean => nowOf() < notBefore;
  /** A read asked for inside the Retry-After window: the retry timer reads once the window is over. */
  let deferred = false;
  const nowOf = (): number => deps.now?.() ?? Date.now();
  /** The cache holds an answer for this account that still counts: a live profile, or a recent `offAt` (#2531). */
  const known = (accountId: string): boolean => {
    if (answered.has(accountId)) return true;
    const cache = readEconomyCache(deps.kv), mine = cache.accounts[accountId];
    if (!mine) return false;
    if (Object.keys(mine).length > 0) return true;
    const at = cache.offAt?.[accountId], age = at === undefined ? -1 : nowOf() - at;
    // Trusted once, then for the whole page load: a page kept open past the window does not start waiting with no new news.
    if (age >= 0 && age < OFF_TRUST_MS) { answered.add(accountId); return true; }
    return false;
  };
  /**
   * Signed in and no economy answer of this account that still counts (#1347 T9, maintainer decision of 2026-11-25 "Wait for
   * first read"; #2531 for an old `live: false`): the economy may be live, so the profile pays nothing locally and sends no
   * command until a read answers.
   */
  const waiting = (): boolean => {
    const session = deps.session();
    return session !== null && !unreadable && !known(session.accountId);
  };
  /**
   * No connection: the browser says so, the last economy request ended in a network error or past the deadline, or the device
   * waits for its first answer and the last read got none (#2531, the indicator rule of #2520: never while that read is pending).
   */
  const offline = (): boolean => {
    if (!deps.online() || failedNetwork) return true;
    return failedFor !== null && failedFor === sessionKey(deps.session()) && waiting();
  };
  /**
   * A device holding an account's save whose identity read got no answer (#2520). The server may own the numbers, so this
   * device pays, claims and sells nothing (`offline`) until the identity answers. Never true for a guest or a pending read.
   */
  const unconfirmed = (): boolean => deps.session() === null && deps.unconfirmed?.() === true;
  // The re-read after a network error (#1515 review): offline ends by itself once the server answers, with no player action.
  let lastProfile: string | null = null, retryArmed = false, retryStep = 0, retryKey: string | null = null;
  function armRetry(): void {
    // A new session starts the back-off again; the Retry-After window (`notBefore`) stays.
    const key = sessionKey(deps.session());
    if (key !== retryKey) { retryKey = key; retryStep = 0; }
    if (retryArmed || !deps.schedule || lastProfile === null) return;
    retryArmed = true;
    const backoff = OFFLINE_RETRY_MS[Math.min(retryStep++, OFFLINE_RETRY_MS.length - 1)]!;
    deps.schedule(Math.max(backoff, notBefore - nowOf()), fireRetry);
  }
  function fireRetry(): void {
    retryArmed = false;
    // The profile read last, not the one this timer started on: the player may have switched meanwhile (#1347 T9).
    if (!(failedNetwork || waiting() || deferred) || lastProfile === null) return;
    // A refusal after this timer was armed set a later Retry-After: wait out the rest, with no read inside the window.
    const rest = notBefore - nowOf();
    if (rest > 0 && deps.schedule) { retryArmed = true; deps.schedule(rest, fireRetry); return; }
    void service.refresh(lastProfile);
  }
  /** A reply with a status is an answer from the server; status 0 is a network error or the deadline. */
  function heard(status: number): void {
    const was = offline();
    failedNetwork = status === 0;
    // The back-off restarts only on an answer (`readInto`): a 429 or a 5xx must not bring the next read forward (#2531).
    if (failedNetwork) armRetry();
    if (offline() !== was) deps.changed();
  }
  async function read(profileId: string): Promise<Outcome> {
    lastProfile = profileId;
    const res = await deps.api.send(ROUTES.accountEconomy, { params: { profileId }, errorBody: true });
    unreadable = res.kind === 'signed-out';
    if (res.kind === 'signed-out') return { kind: 'keep', failed: false };
    if (res.kind !== 'ok' && res.retryAfterMs !== null) notBefore = Math.max(notBefore, nowOf() + res.retryAfterMs);
    heard(res.status);
    if (res.status === 404) return (res.body as { error?: unknown } | undefined | null)?.error === 'unknown-profile' ? { kind: 'gone' } : { kind: 'off' };
    // A 401 is the server's answer that this session is not valid: the identity read signs out, the connection is fine.
    if (res.kind === 'unauthorized') return { kind: 'keep', failed: false };
    if (res.kind !== 'ok' || !ROUTES.accountEconomy.res(res.body)) return { kind: 'keep', failed: true };
    const body = res.body;
    if (!body.live) return { kind: 'off' };
    const entry: EconomyEntry = { gold: body.gold, xp: body.xp, owned: body.owned, revision: body.revision };
    if (body.quests !== undefined) entry.quests = parseQuestState(body.quests);
    return { kind: 'live', entry };
  }
  /** Stores an answer of the account; true when a profile's numbers changed (a stamp alone is no news for the screens). */
  function store(accountId: string, profileId: string, out: Exclude<Outcome, { kind: 'keep' }>): boolean {
    const cache = readEconomyCache(deps.kv), offAt = cache.offAt ?? {};
    let mine = cache.accounts[accountId], changed = false;
    if (out.kind === 'off') {
      // `off` stays cached as an empty account: the answer is known, and not live.
      if (!mine || Object.keys(mine).length > 0) { mine = cache.accounts[accountId] = {}; changed = true; }
    } else if (out.kind === 'gone') {
      if (!mine) { mine = cache.accounts[accountId] = {}; changed = true; } else if (profileId in mine) { delete mine[profileId]; changed = true; }
    } else {
      mine ??= cache.accounts[accountId] = {};
      const old = mine[profileId];
      if (!old || JSON.stringify(old) !== JSON.stringify(out.entry)) { mine[profileId] = out.entry; changed = true; }
    }
    const before = offAt[accountId];
    if (Object.keys(mine).length === 0) offAt[accountId] = nowOf(); else delete offAt[accountId];
    if (!changed && offAt[accountId] === before) return false;
    if (Object.keys(offAt).length > 0) cache.offAt = offAt; else delete cache.offAt;
    writeEconomyCache(deps.kv, cache);
    return changed;
  }
  /** Reads the route once and updates the cache. */
  async function readInto(profileId: string): Promise<void> {
    const session = deps.session();
    if (!session) return;
    // Inside the Retry-After window a wake keeps or arms the timer and sends nothing.
    if (held()) { lastProfile = profileId; deferred = true; armRetry(); return; }
    deferred = false;
    const out = await read(profileId);
    // The session may have changed while the request ran: the answer belongs to the account that asked.
    const shownBefore = `${offline()}:${waiting()}`;
    let changed = false;
    if (out.kind === 'keep') {
      failedFor = out.failed ? sessionKey(session) : null;
      if (waiting()) armRetry();
    } else {
      failedFor = null; retryStep = 0;
      answered.add(session.accountId);
      changed = store(session.accountId, profileId, out);
    }
    if (changed || `${offline()}:${waiting()}` !== shownBefore) deps.changed();
  }
  const zoneOf = (): string => deps.zone?.() ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  /** The server's quests show a past daily or weekly period: a visit draws the current ones. */
  const stale = (q: QuestState | null | undefined): boolean => {
    if (!q) return false;
    const cal = calendarAt(nowOf(), q.zone);
    return q.daily.key < cal.day || q.weekly.key < cal.week;
  };
  const visits = createEconomyVisits({
    accountId: () => deps.session()?.accountId ?? null,
    guarded: profileId => service.guarded(profileId), live: profileId => service.live(profileId), offline, held,
    quests: profileId => view(profileId)?.quests, stale, read: readInto, now: nowOf, zone: zoneOf, schedule: deps.schedule,
    async sendVisit(profileId) {
      const res = await deps.api.send(ROUTES.questVisit, { body: { profileId } });
      if (res.kind !== 'signed-out') heard(res.status);
      return res;
    },
  });
  const service: EconomyService = {
    view,
    live: profileId => view(profileId) !== null,
    guarded: profileId => view(profileId) !== null || waiting(),
    signedIn: () => deps.session() !== null || unconfirmed(),
    account: () => deps.session()?.accountId ?? null,
    shown(profileId) {
      const v = view(profileId);
      return v ? { gold: v.gold, xp: v.xp, pending: deps.pending(profileId) } : null;
    },
    refresh: visits.refresh,
    settled(profileId) { if (service.guarded(profileId)) void service.refresh(profileId); },
    visit: visits.visit,
    offline,
    unconfirmed,
    mode: profileId => (view(profileId) !== null ? (offline() ? 'offline' : 'live') : waiting() || unconfirmed() ? 'offline' : 'local'),
    quests(profileId) {
      if (service.mode(profileId) === 'local') return undefined;
      const v = view(profileId);
      return v ? v.quests : null;
    },
    busy: profileId => inFlight.has(profileId),
    async command(cmd) {
      const session = deps.session();
      if (!session) return { kind: 'failed' };
      if (inFlight.has(cmd.profileId)) return { kind: 'busy' };
      if (offline() || (waiting() && view(cmd.profileId) === null)) return { kind: 'offline' };
      lastProfile = cmd.profileId;
      const descriptor = economyCommand(cmd), target = descriptor.target;
      const same = (e: PendingCommand): boolean => e.accountId === session.accountId && e.kind === cmd.kind && e.profileId === cmd.profileId && e.target === target;
      inFlight.add(cmd.profileId);
      try {
        const doc = readEconomyCommands(deps.kv);
        let entry = doc.entries.find(same);
        if (!entry) {
          entry = { accountId: session.accountId, kind: cmd.kind, profileId: cmd.profileId, target, requestId: deps.newRequestId() };
          doc.entries.push(entry);
          // Stored before the send: a reply lost on the way is retried with the same id, so the server books it once.
          if (!writeEconomyCommands(deps.kv, doc)) return { kind: 'failed' };
        }
        const forget = (): void => {
          const left = readEconomyCommands(deps.kv);
          left.entries = left.entries.filter(e => !same(e));
          writeEconomyCommands(deps.kv, left);
        };
        const requestId = entry.requestId;
        const res = await deps.api.send(descriptor.route, { body: descriptor.body({ requestId, quoteVersion: CATALOGUE_VERSION }), errorBody: true });
        if (res.kind === 'signed-out') return { kind: 'failed' };
        heard(res.status);
        if (res.kind === 'ok') {
          const reply = descriptor.route.res(res.body) ? res.body : null;
          if (!reply) return { kind: 'failed' };
          forget();
          await service.refresh(cmd.profileId);
          return { kind: 'ok', reply };
        }
        if (res.status === 0) return { kind: 'offline' };
        const body = res.body as { error?: unknown; version?: unknown; missing?: unknown; level?: unknown } | null | undefined;
        if (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 429 && typeof body?.error === 'string') {
          forget();
          // A refused claim (another device, a new day): what is shown is not what the server has. One read, which honours a Retry-After.
          if (cmd.kind === 'quest') await service.refresh(cmd.profileId);
          return {
            kind: 'refused', error: body.error,
            ...(typeof body.level === 'number' ? { level: body.level } : {}),
            ...(typeof body.version === 'number' ? { version: body.version } : {}), ...(typeof body.missing === 'number' ? { missing: body.missing } : {}),
          };
        }
        return { kind: 'failed' };
      } finally {
        inFlight.delete(cmd.profileId);
      }
    },
  };
  return service;
}
