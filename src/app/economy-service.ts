import { ROUTES, type Res } from '@wobble/shared/protocol';
import { CATALOGUE_VERSION } from '@wobble/shared/match';
import { readEconomyCache, readEconomyCommands, writeEconomyCache, writeEconomyCommands, type EconomyEntry, type PendingCommand } from '../storage/account-economy';
import type { KeyValueStore } from '../storage/kv-repository';
import { parseQuestState } from '../storage/quest-codec';
import { calendarAt } from '../profile/quest-calendar';
import type { QuestState } from '../config/quests';
import type { AccountRequests } from './account-request';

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
export type EconomyCommand =
  | { kind: 'shop'; profileId: string; itemId: string }
  | { kind: 'set'; profileId: string; setId: string }
  | { kind: 'achievement'; profileId: string; id: string; tier: number }
  | { kind: 'quest'; profileId: string; questId: string };
export type CommandReply = Res<'shopPurchase'> | Res<'shopSetPurchase'> | Res<'achievementClaim'> | Res<'questClaim'>;
/** `refused`: the server said no, with its `error` (`version` of a stale quote, `missing` gold of a short one). `offline`: not sent, or lost on the way: the same command may be sent again. `failed`: not booked, no news why. */
export type CommandResult =
  | { kind: 'ok'; reply: CommandReply }
  | { kind: 'refused'; error: string; version?: number; missing?: number }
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
  /** The catalogue version of a purchase quote; defaults to this bundle's. A seam for the stale-quote test. */
  quoteVersion?(): number;
  session(): { accountId: string; csrfToken: string } | null;
  /** The cache changed: screens that show a number re-render. */
  changed(): void;
  /** Gold estimate of the results of this profile that wait for the server. */
  pending(profileId: string): number;
}

export const ECONOMY_DEADLINE_MS = 10_000;
/** While offline after a network error, the economy is read again after these delays; the last one repeats until an answer comes. */
export const OFFLINE_RETRY_MS = [5_000, 15_000, 30_000, 60_000] as const;
/**
 * The W01 visit (#1549): the wait before the next attempt of the same profile and client day, after the 1st, 2nd, … attempt, and
 * the attempts per profile and client day. At most 6 visits a day, the 2nd at least 30 s after the 1st: the route cannot be
 * hammered, and a device clock up to about 18 minutes ahead of the server still gets the new day drawn by the scheduled re-visits.
 */
export const REVISIT_MS = [30_000, 60_000, 120_000, 300_000, 600_000] as const;
export const VISIT_ATTEMPTS = 6;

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
  let failedNetwork = false;
  /** A read could not be sent at all: this device holds no secret for the signed-in account, so no answer can come. */
  let unreadable = false;
  const inFlight = new Set<string>();
  /**
   * Signed in and no economy answer of this account cached yet (#1347 T9, maintainer decision of 2026-11-25 "Wait for first
   * read"): the economy may be live, so the profile pays nothing locally and sends no command until a read answers.
   */
  const waiting = (): boolean => {
    const session = deps.session();
    return session !== null && !unreadable && !(session.accountId in readEconomyCache(deps.kv).accounts);
  };
  const offline = (): boolean => !deps.online() || failedNetwork;
  // The re-read after a network error (#1515 review): offline ends by itself once the server answers, with no player action.
  let lastProfile: string | null = null, retryArmed = false, retryStep = 0;
  function armRetry(): void {
    if (retryArmed || !deps.schedule || lastProfile === null) return;
    retryArmed = true;
    deps.schedule(OFFLINE_RETRY_MS[Math.min(retryStep++, OFFLINE_RETRY_MS.length - 1)]!, () => {
      retryArmed = false;
      // The profile read last, not the one this timer started on: the player may have switched meanwhile (#1347 T9).
      if ((failedNetwork || waiting()) && lastProfile !== null) void service.refresh(lastProfile);
    });
  }
  /** A reply with a status is an answer from the server; status 0 is a network error or the deadline. */
  function heard(status: number): void {
    const was = offline();
    failedNetwork = status === 0;
    if (failedNetwork) armRetry(); else retryStep = 0;
    if (offline() !== was) deps.changed();
  }
  async function read(profileId: string): Promise<Outcome> {
    lastProfile = profileId;
    const res = await deps.api.send(ROUTES.accountEconomy, { params: { profileId }, errorBody: true });
    unreadable = res.kind === 'signed-out';
    if (res.kind === 'signed-out') return { kind: 'keep' };
    heard(res.status);
    if (res.status === 404) return (res.body as { error?: unknown } | undefined | null)?.error === 'unknown-profile' ? { kind: 'gone' } : { kind: 'off' };
    if (res.kind !== 'ok' || !ROUTES.accountEconomy.res(res.body)) return { kind: 'keep' };
    const body = res.body;
    if (!body.live) return { kind: 'off' };
    const entry: EconomyEntry = { gold: body.gold, xp: body.xp, owned: body.owned, revision: body.revision };
    if (body.quests !== undefined) entry.quests = parseQuestState(body.quests);
    return { kind: 'live', entry };
  }
  /** Reads the route once and updates the cache. */
  async function readInto(profileId: string): Promise<void> {
    const session = deps.session();
    if (!session) return;
    const out = await read(profileId);
    if (out.kind === 'keep') { if (waiting()) armRetry(); return; }
    // The session may have changed while the request ran: the answer belongs to the account that asked.
    const cache = readEconomyCache(deps.kv);
    // `off` stays cached as an empty account: the answer is known, and not live.
    if (out.kind === 'off') {
      const mine = cache.accounts[session.accountId];
      if (mine && Object.keys(mine).length === 0) return;
      cache.accounts[session.accountId] = {};
    } else if (out.kind === 'gone') {
      const mine = cache.accounts[session.accountId];
      if (mine && !(profileId in mine)) return;
      if (mine) delete mine[profileId]; else cache.accounts[session.accountId] = {};
    } else {
      const mine = cache.accounts[session.accountId] ?? (cache.accounts[session.accountId] = {});
      const old = mine[profileId];
      if (old && JSON.stringify(old) === JSON.stringify(out.entry)) return;
      mine[profileId] = out.entry;
    }
    writeEconomyCache(deps.kv, cache);
    deps.changed();
  }
  const nowOf = (): number => deps.now?.() ?? Date.now();
  const zoneOf = (): string => deps.zone?.() ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  /** The server's quests show a past daily or weekly period: a visit draws the current ones. */
  const stale = (q: QuestState | null | undefined): boolean => {
    if (!q) return false;
    const cal = calendarAt(nowOf(), q.zone);
    return q.daily.key < cal.day || q.weekly.key < cal.week;
  };
  /** One profile's visits on one client day: done once a read after a visit shows the current periods. */
  interface VisitDay { done: boolean; attempts: number; next: number; timer: boolean }
  const days = new Map<string, VisitDay>(), visiting = new Map<string, Promise<boolean>>();
  /** Profiles whose activation's visit could not go out (offline, no answer): the next read sends it. */
  const owed = new Set<string>();
  const dayKey = (accountId: string, profileId: string): string =>
    `${accountId}\u0000${profileId}\u0000${calendarAt(nowOf(), view(profileId)?.quests?.zone ?? zoneOf()).day}`;
  /**
   * One visit attempt for one trigger (#1549): the start, the sign-in, a profile switch, a return to the tab, a clock reset, a read
   * that shows a past period, a scheduled re-visit. Nothing for a guest, a profile the server does not own, offline (then owed), a
   * day already done, before the day's next allowed attempt, or past `VISIT_ATTEMPTS`. A second caller while one runs joins it.
   * True when this trigger sent or joined a visit the server answered; its read follows.
   */
  function attemptVisit(profileId: string): Promise<boolean> {
    const session = deps.session();
    if (!session || !service.guarded(profileId)) return Promise.resolve(false);
    if (offline()) { owed.add(profileId); return Promise.resolve(false); }
    const key = dayKey(session.accountId, profileId), day = days.get(key) ?? { done: false, attempts: 0, next: 0, timer: false };
    const running = visiting.get(key);
    if (running) return running;
    if (day.done || day.attempts >= VISIT_ATTEMPTS || nowOf() < day.next) return Promise.resolve(false);
    day.attempts++;
    day.next = nowOf() + REVISIT_MS[Math.min(day.attempts - 1, REVISIT_MS.length - 1)]!;
    days.set(key, day);
    const sent = (async () => {
      const res = await deps.api.send(ROUTES.questVisit, { body: { profileId } });
      if (res.kind === 'signed-out') return false;
      heard(res.status);
      if (res.status === 0) { owed.add(profileId); return false; }
      owed.delete(profileId);
      return res.status === 204;
    })().finally(() => visiting.delete(key));
    visiting.set(key, sent);
    return sent;
  }
  /**
   * After a visit's read: the day is done when the server's quests show the current periods by this device's clock. While they
   * still show a past one (the device's clock is ahead of the server's, so the server drew the old day), one re-visit is scheduled
   * at the day's next allowed attempt; the attempts bound them.
   */
  function afterVisit(profileId: string): void {
    const session = deps.session();
    if (!session) return;
    const key = dayKey(session.accountId, profileId), day = days.get(key);
    if (!day || day.done) return;
    const q = view(profileId)?.quests;
    if (q && !stale(q)) { day.done = true; return; }
    if (!q || day.timer || day.attempts >= VISIT_ATTEMPTS || !deps.schedule) return;
    day.timer = true;
    deps.schedule(Math.max(0, day.next - nowOf()), () => { day.timer = false; void service.visit(profileId); });
  }
  const service: EconomyService = {
    view,
    live: profileId => view(profileId) !== null,
    guarded: profileId => view(profileId) !== null || waiting(),
    shown(profileId) {
      const v = view(profileId);
      return v ? { gold: v.gold, xp: v.xp, pending: deps.pending(profileId) } : null;
    },
    async refresh(profileId) {
      await readInto(profileId);
      // A read that shows a past daily or weekly period (a new day began offline or with the tab open, #1549 review), or that
      // follows an activation whose visit could not go out: one visit attempt, then its read.
      if (service.live(profileId) && (owed.has(profileId) || stale(view(profileId)?.quests)) && (await attemptVisit(profileId))) {
        await readInto(profileId);
        afterVisit(profileId);
      }
    },
    settled(profileId) { if (service.guarded(profileId)) void service.refresh(profileId); },
    async visit(profileId) {
      // One attempt for this trigger: before the read when the server already owns the profile, else after the first read shows it.
      const first = service.guarded(profileId);
      let sent = first && (await attemptVisit(profileId));
      await readInto(profileId);
      if (!first && service.live(profileId)) { sent = await attemptVisit(profileId); if (sent) await readInto(profileId); }
      if (sent) afterVisit(profileId);
    },
    offline,
    mode: profileId => (view(profileId) !== null ? (offline() ? 'offline' : 'live') : waiting() ? 'offline' : 'local'),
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
      const target = cmd.kind === 'shop' ? cmd.itemId : cmd.kind === 'set' ? cmd.setId : cmd.kind === 'quest' ? cmd.questId : `${cmd.id}:${cmd.tier}`;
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
        const quoteVersion = deps.quoteVersion?.() ?? CATALOGUE_VERSION;
        const res = cmd.kind === 'shop'
          ? await deps.api.send(ROUTES.shopPurchase, { body: { profileId: cmd.profileId, itemId: cmd.itemId, quoteVersion, requestId }, errorBody: true })
          : cmd.kind === 'set'
            ? await deps.api.send(ROUTES.shopSetPurchase, { body: { profileId: cmd.profileId, setId: cmd.setId, quoteVersion, requestId }, errorBody: true })
          : cmd.kind === 'quest'
            ? await deps.api.send(ROUTES.questClaim, { body: { profileId: cmd.profileId, questId: cmd.questId, requestId }, errorBody: true })
            : await deps.api.send(ROUTES.achievementClaim, { body: { profileId: cmd.profileId, id: cmd.id, tier: cmd.tier, requestId }, errorBody: true });
        if (res.kind === 'signed-out') return { kind: 'failed' };
        heard(res.status);
        if (res.kind === 'ok') {
          const guard: (v: unknown) => v is CommandReply = cmd.kind === 'shop' ? ROUTES.shopPurchase.res : cmd.kind === 'set' ? ROUTES.shopSetPurchase.res : cmd.kind === 'quest' ? ROUTES.questClaim.res : ROUTES.achievementClaim.res;
          const reply = guard(res.body) ? res.body : null;
          if (!reply) return { kind: 'failed' };
          forget();
          await service.refresh(cmd.profileId);
          return { kind: 'ok', reply };
        }
        if (res.status === 0) return { kind: 'offline' };
        const body = res.body as { error?: unknown; version?: unknown; missing?: unknown } | null | undefined;
        if (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 429 && typeof body?.error === 'string') {
          forget();
          return {
            kind: 'refused', error: body.error,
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
