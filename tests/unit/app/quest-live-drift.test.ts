import { describe, expect, it } from 'vitest';
import { ROUTES, type MatchTicket, type MatchVerdict } from '@wobble/shared/protocol';
import type { QuestInstance, QuestState } from '../../../src/config/quests';
import { activateQuests } from '../../../src/profile/quest-model';
import { questInventory } from '../../../src/profile/quest-inventory';
import { newProfileStats } from '../../../src/profile/model';
import { decodeProfiles } from '../../../src/storage/profile-codec';
import { encodeStats } from '../../../src/storage/stats-codec';
import { createQuestService, type QuestCreditEvent } from '../../../src/app/quest-service';
import { createEconomyService, type EconomyService } from '../../../src/app/economy-service';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { questResultOf } from '../../../packages/server/src/quest-ledger';
import { ZONE, profileBody } from '../../../packages/server/test/quest-fixtures';
import { resultUrl } from '../../../packages/server/test/match-http';
import { economyApi, economyRig, fetchVia, type Held } from './economy-rig';

// #1549 AC-1: the opening (#1539) took over the save's gold, XP and claimed quests, but not the progress of unclaimed ones. The
// server keeps counting from its own shadow state, so a quest the client shows finished after one more live match is refused.
/** Thursday 2026-11-19 10:00 UTC: the quest period the shared ticket fixtures declare. */
const THURSDAY = Date.UTC(2026, 10, 19, 10);
const PID = 'p1';
const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
const inventory = questInventory(decodeProfiles(JSON.stringify([profileBody(PID)]), null, () => PID).profiles[0]!);
const current = (s: QuestState): QuestInstance[] => [...s.daily.quests, ...s.weekly.quests];

type Rig = Awaited<ReturnType<typeof economyRig>>;
/** `name` signed in with the one profile `PID`, its stats document holding `quests`: what the client stored before the switch. */
async function holder(r: Rig, name: string, quests: QuestState, also: string[] = []): Promise<Held> {
  const a = await r.signIn(name);
  const id = ((await r.app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json() as { accountId: string }).accountId;
  const read = await r.app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
  const st = newProfileStats();
  st.quests = quests;
  const docs = [{ key: `profile:${PID}`, body: profileBody(PID), updatedAt: r.now() }, { key: `stats:${PID}`, body: JSON.parse(encodeStats(st)) as unknown, updatedAt: r.now() }];
  for (const id of also) {
    const other = newProfileStats();
    other.quests = activateQuests(undefined, { profileId: id, now: r.now(), zone: ZONE, inventory, intentional: false }).state;
    docs.push({ key: `profile:${id}`, body: profileBody(id), updatedAt: r.now() }, { key: `stats:${id}`, body: JSON.parse(encodeStats(other)) as unknown, updatedAt: r.now() });
  }
  const sel = await r.app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
    payload: JSON.stringify({ local: docs, accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
  expect(sel.statusCode).toBe(200);
  return { ...a, id };
}
/** One recorded bot match of `a` on a server ticket, uploaded and verified: the server credits its quests. */
async function play(r: Rig, a: Held): Promise<{ ticket: MatchTicket; verdict: Extract<MatchVerdict, { status: 'accepted' }> }> {
  const t = await r.ticketAndLog(a, PID);
  const res = await r.app.inject({ method: 'POST', url: resultUrl(t.ticket.id), headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify({ ...t.submission, version: t.version }) });
  expect(res.statusCode, res.body).toBe(200);
  return { ticket: t.ticket, verdict: res.json() as Extract<MatchVerdict, { status: 'accepted' }> };
}

/** The economy of `a` as the wiring builds it; `session` null: a guest. */
interface EconomyOver {
  session?: boolean; online?: () => boolean; visits?: string[];
  /** The device clock's offset from the server's, in ms (positive: ahead). */
  skew?: number;
  /** Scheduled runs (the re-visit), kept for the test to fire. */
  timers?: { ms: number; run: () => void }[];
  /** The status every visit answers instead of the server's (a rate limit, a busy server). */
  visitStatus?: number;
}
function economyOf(r: Rig, a: Held, over: EconomyOver = {}): EconomyService {
  let n = 0;
  const isVisit = (url: string, method: string) => method === 'POST' && url.endsWith(ROUTES.questVisit.path);
  const via = fetchVia(r.app, a, { fail: (url, method) => { if (isVisit(url, method)) over.visits?.push(url); return null; } });
  const f: typeof fetch = over.visitStatus === undefined ? via : (async (input, init) => {
    const url = String(input), method = init?.method ?? 'GET';
    if (!isVisit(url, method)) return via(input, init);
    over.visits?.push(url);
    return new Response(JSON.stringify({ error: 'busy' }), { status: over.visitStatus, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return createEconomyService({
    kv: memory(), api: economyApi(f, a), online: over.online ?? (() => true), newRequestId: () => `req${++n}`, now: () => r.now() + (over.skew ?? 0), zone: () => ZONE,
    ...(over.timers ? { schedule: (ms: number, run: () => void) => { over.timers!.push({ ms, run }); } } : {}),
    session: () => (over.session === false ? null : { accountId: a.id, csrfToken: a.headers['x-csrf-token']! }), changed: () => undefined, pending: () => 0,
  });
}
/** The client's quest service on `quests` as saved, with the economy's quests wired as `wire/account.ts` wires them. */
function clientOf(r: Rig, quests: QuestState, economy: EconomyService | null) {
  const stats = newProfileStats();
  stats.quests = structuredClone(quests);
  return createQuestService({
    getStats: id => (id === PID ? stats : undefined), inventory: () => inventory, activeProfileId: () => PID, now: r.now, zone: () => ZONE,
    saveStats: async () => ({ ok: true }), schedule: () => () => undefined, reportSave: () => undefined,
    ...(economy ? { server: (id: string) => economy.quests(id) } : {}),
  });
}

/**
 * The production fault: a save holds a quest one match short of its target, unclaimed, that the server never saw counted (play
 * without a ticket before the switch). The switch opens; then one live match is played, verified, credited and settled locally.
 */
async function afterTheOpening(over: { economyLive?: boolean } = {}) {
  const live = over.economyLive ?? true;
  const r = await economyRig({ economyLive: live, startAt: THURSDAY, openLater: true });
  const fresh = activateQuests(undefined, { profileId: PID, now: r.now(), zone: ZONE, inventory, intentional: false }).state;
  // A probe account learns what one recorded match moves on the server, before the switch (shadow).
  const probe = await holder(r, 'probe', fresh);
  await play(r, probe);
  const moved = current((await r.store.quests.state(probe.id, PID))!).find(q => q.progress > 0 && q.progress < q.target);
  expect(moved, 'expected a quest one recorded match moves but does not finish').toBeDefined();
  const step = moved!.progress, questId = moved!.id;
  const saved = structuredClone(fresh);
  current(saved).find(q => q.id === questId)!.progress = moved!.target - step;
  const a = await holder(r, 'player', saved);
  if (live) expect((await r.store.cutover.open(r.now())).opened).toBeGreaterThan(0);
  const economy = economyOf(r, a), quests = clientOf(r, saved, economy);
  await economy.visit(PID);
  await quests.activate(PID, true);
  const { ticket, verdict } = await play(r, a);
  quests.start([{ matchId: ticket.id, profileId: PID, side: 0, rules: { mode: 'bot', custom: { ...ticket.rules.custom }, turbo: ticket.rules.turbo, setsMode: ticket.rules.setsMode } as never, loadout: { color: '', items: [], ball: '' }, botLevel: ticket.rules.level }]);
  await quests.settle(questResultOf(verdict.result));
  economy.settled(PID);
  await economy.refresh(PID);
  return { r, a, economy, quests, questId, step, target: moved!.target };
}

describe('1549 quest progress after the opening', () => {
  it('AC-1/AC-2: while live the client shows the server\'s progress, so it offers no claim the server refuses as unfinished', async () => {
    const x = await afterTheOpening();
    const server = current((await x.r.store.quests.state(x.a.id, PID))!).find(q => q.id === x.questId)!;
    expect(server.progress, 'expected the server to count only the live match').toBe(x.step);
    expect(x.economy.live(PID)).toBe(true);
    const shown = current(x.quests.view(PID).state!).find(q => q.id === x.questId)!;
    expect([shown.progress, shown.target], 'expected the client to show the server progress, not its save progress').toEqual([x.step, x.target]);
    expect(await x.economy.command({ kind: 'quest', profileId: PID, questId: x.questId })).toEqual({ kind: 'refused', error: 'unfinished' });
  });

  it('AC-4: with the switch off the client shows its own progress, as before', async () => {
    const x = await afterTheOpening({ economyLive: false });
    expect(x.economy.mode(PID)).toBe('local');
    const shown = current(x.quests.view(PID).state!).find(q => q.id === x.questId)!;
    expect(shown.progress, 'expected the save progress plus the match').toBe(x.target);
  });

  it('AC-4: a guest sees its own quests; no read, no visit', async () => {
    const r = await economyRig({ economyLive: true, startAt: THURSDAY });
    const fresh = activateQuests(undefined, { profileId: PID, now: r.now(), zone: ZONE, inventory, intentional: false }).state;
    const a = await holder(r, 'guest-device', fresh);
    const economy = economyOf(r, a, { session: false }), quests = clientOf(r, fresh, economy);
    await economy.visit(PID);
    await quests.activate(PID, true);
    expect(economy.quests(PID)).toBeUndefined();
    expect(quests.view(PID).state?.daily.key).toBe(fresh.daily.key);
    expect(await r.store.quests.state(a.id, PID), 'expected no visit sent').toBeNull();
  });

  it('while live, before the first read answers and offline without one, the quests show as loading', async () => {
    const r = await economyRig({ economyLive: true, startAt: THURSDAY });
    const fresh = activateQuests(undefined, { profileId: PID, now: r.now(), zone: ZONE, inventory, intentional: false }).state;
    const a = await holder(r, 'waiting', fresh);
    const economy = economyOf(r, a, { online: () => false }), quests = clientOf(r, fresh, economy);
    await economy.visit(PID);
    await quests.activate(PID, true);
    expect(quests.view(PID)).toEqual({ state: null, status: 'loading', pendingReceiptIds: [] });
  });

  it('an intentional activation sends the visit: the server draws the periods then, and the client shows that draw', async () => {
    const r = await economyRig({ economyLive: true, startAt: THURSDAY });
    const fresh = activateQuests(undefined, { profileId: PID, now: r.now(), zone: ZONE, inventory, intentional: false }).state;
    const a = await holder(r, 'visitor', fresh);
    expect(await r.store.quests.state(a.id, PID)).toBeNull();
    const economy = economyOf(r, a), quests = clientOf(r, fresh, economy);
    await economy.visit(PID);
    const drawn = await r.store.quests.state(a.id, PID);
    expect(drawn, 'expected the visit to draw the server periods').not.toBeNull();
    expect(quests.view(PID).state?.weekly.quests.map(q => [q.id, q.typeId, q.target, q.progress])).toEqual(drawn!.weekly.quests.map(q => [q.id, q.typeId, q.target, q.progress]));
  });
});

describe('1549 quest service with server-owned quests', () => {
  const base = activateQuests(undefined, { profileId: PID, now: THURSDAY, zone: ZONE, inventory, intentional: false }).state;
  const service = (server: () => QuestState | null | undefined) => {
    const stats = newProfileStats();
    stats.quests = structuredClone(base);
    return createQuestService({
      getStats: id => (id === PID ? stats : undefined), inventory: () => inventory, activeProfileId: () => PID, now: () => THURSDAY + 1000, zone: () => ZONE,
      saveStats: async () => ({ ok: true }), schedule: () => () => undefined, reportSave: () => undefined, server,
    });
  };

  it('announces a quest once when the server state turns it claimable; the first state seen announces nothing', () => {
    let s: QuestState = structuredClone(base);
    const q = service(() => s), events: (QuestCreditEvent | undefined)[] = [];
    q.subscribe(e => events.push(e));
    s.daily.quests[0]!.progress = s.daily.quests[0]!.target;
    q.serverChanged(PID);
    expect(events.filter(Boolean)).toEqual([]);
    s = structuredClone(s);
    s.daily.quests[1]!.progress = s.daily.quests[1]!.target;
    q.serverChanged(PID);
    q.serverChanged(PID);
    expect(events.filter(Boolean)).toEqual([{ kind: 'ready', profileId: PID, gold: s.daily.quests[1]!.gold, instanceIds: [s.daily.quests[1]!.id] }]);
  });

  it('a server state of past periods shows as the server holds it, its archive never; only no state shows as loading', () => {
    const old = structuredClone(base);
    old.daily.key = '2026-11-18';
    expect(service(() => old).view(PID).state?.daily.key).toBe('2026-11-18');
    expect(service(() => null).view(PID)).toEqual({ state: null, status: 'loading', pendingReceiptIds: [] });
    const withArchive = { ...structuredClone(base), archived: [structuredClone(old.daily)] };
    expect(service(() => withArchive).view(PID).state?.archived).toEqual([]);
  });

  it('undefined: the client\'s own state, unchanged', async () => {
    const q = service(() => undefined);
    await q.activate(PID, true);
    expect(q.view(PID).state?.daily.quests.map(x => x.id)).toEqual(base.daily.quests.map(x => x.id));
  });
});

describe('1549 review: the visit and a new day', () => {
  const DAY = 86_400_000;
  const fresh = (r: Rig) => activateQuests(undefined, { profileId: PID, now: r.now(), zone: ZONE, inventory, intentional: false }).state;

  it('sends one visit per activation: one at the start whatever asks, none on a return the same day, one the next day and one on a profile switch', async () => {
    const r = await economyRig({ economyLive: true, startAt: THURSDAY });
    const a = await holder(r, 'counted', fresh(r), ['p2']), visits: string[] = [];
    const economy = economyOf(r, a, { visits });
    // The start: the quest activation, the profile's activation and the sign-in each ask at once.
    await Promise.all([economy.visit(PID), economy.visit(PID), economy.visit(PID)]);
    expect(visits, 'expected one visit at the start').toHaveLength(1);
    await economy.visit(PID);
    expect(visits, 'expected no second visit on a return to the tab the same day').toHaveLength(1);
    r.advance(DAY);
    await economy.visit(PID);
    expect(visits, 'expected one visit on a return the next day').toHaveLength(2);
    await economy.visit('p2');
    expect(visits, 'expected one visit for the profile switched to').toHaveLength(3);
  });

  it('a new day that began offline: the read once online sends the visit and shows the current quests, not loading', async () => {
    const r = await economyRig({ economyLive: true, startAt: THURSDAY });
    const a = await holder(r, 'offline-day', fresh(r));
    let online = true;
    const visits: string[] = [], economy = economyOf(r, a, { online: () => online, visits }), quests = clientOf(r, fresh(r), economy);
    await economy.visit(PID);
    expect(quests.view(PID).state?.daily.key).toBe('2026-11-19');
    r.advance(DAY);
    online = false;
    await economy.visit(PID);
    expect(quests.view(PID).state?.daily.key, 'expected the server\'s own (past) period while offline, not loading').toBe('2026-11-19');
    online = true;
    await economy.refresh(PID);   // the `online` listener and the offline retry read this way
    expect(visits).toHaveLength(2);
    expect(quests.view(PID).state?.daily.key).toBe('2026-11-20');
  });

  it('a new day with the tab open: the clock tells the economy, which draws and reads the current quests', async () => {
    const r = await economyRig({ economyLive: true, startAt: Date.UTC(2026, 10, 19, 22, 50) });
    const a = await holder(r, 'midnight', fresh(r));
    const visits: string[] = [], economy = economyOf(r, a, { visits }), timers: (() => void)[] = [];
    const stats = newProfileStats();
    stats.quests = fresh(r);
    let told: Promise<void> = Promise.resolve();
    const quests = createQuestService({
      getStats: id => (id === PID ? stats : undefined), inventory: () => inventory, activeProfileId: () => PID, now: r.now, zone: () => ZONE,
      saveStats: async () => ({ ok: true }), schedule: (_ms, run) => { timers.push(run); return () => undefined; }, reportSave: () => undefined,
      server: id => economy.quests(id), periodChanged: id => { told = economy.visit(id); },
    });
    await economy.visit(PID);
    await quests.activate(PID, true);
    expect(quests.view(PID).state?.daily.key).toBe('2026-11-19');
    r.advance(20 * 60_000);   // past midnight in Berlin
    timers.at(-1)!();
    await told;
    expect(visits).toHaveLength(2);
    expect(quests.view(PID).state?.daily.key).toBe('2026-11-20');
  });
});

describe('1549 re-review: device clock and server clock differ', () => {
  const MIN = 60_000;
  /** Berlin 23:59 on 2026-11-19, `before` ms before midnight by the server's clock. */
  const beforeMidnight = (before: number) => Date.UTC(2026, 10, 19, 23) - before;
  async function skewed(name: string, skew: number, before: number) {
    const r = await economyRig({ economyLive: true, startAt: beforeMidnight(before) });
    const fresh = activateQuests(undefined, { profileId: PID, now: r.now(), zone: ZONE, inventory, intentional: false }).state;
    const a = await holder(r, name, fresh);
    const visits: string[] = [], timers: { ms: number; run: () => void }[] = [];
    const economy = economyOf(r, a, { visits, timers, skew }), quests = clientOf(r, fresh, economy);
    return { r, economy, quests, visits, timers };
  }
  const daily = (q: ReturnType<typeof clientOf>) => q.view(PID).state?.daily.key ?? 'loading';
  /** Fires every scheduled re-visit in turn, moving both clocks by its wait, until the device's day is done or none is left. */
  async function rollTo(x: Awaited<ReturnType<typeof skewed>>, day: string): Promise<string[]> {
    const seen: string[] = [];
    while (daily(x.quests) !== day && x.timers.length) {
      const t = x.timers.shift()!;
      x.r.advance(t.ms);
      t.run();
      for (let i = 0; i < 20; i++) await Promise.resolve();
      await x.economy.refresh(PID);
      seen.push(daily(x.quests));
    }
    return seen;
  }

  for (const [label, skew] of [['5 s', 5_000], ['5 min', 5 * MIN]] as const) {
    it(`device clock ${label} ahead: the old period shows (never loading) and bounded re-visits draw the new day`, async () => {
      const x = await skewed(`ahead${skew}`, skew, skew + 10_000);
      await x.economy.visit(PID);
      expect(daily(x.quests)).toBe('2026-11-19');
      // The device passes midnight first: its clock reset asks for a visit while the server still draws the old day.
      x.r.advance(11_000);   // device: 1 s past midnight; server: still before it
      await x.economy.visit(PID);
      expect(daily(x.quests), 'expected the server\'s old period, not loading').toBe('2026-11-19');
      const seen = await rollTo(x, '2026-11-20');
      expect(seen.filter(d => d === 'loading'), 'expected no loading while the server rolls').toEqual([]);
      expect(seen.length, 'expected the new day drawn by a scheduled re-visit').toBeGreaterThan(0);
      expect(daily(x.quests)).toBe('2026-11-20');
      expect(x.visits.length, 'expected at most 6 visits for the new day').toBeLessThanOrEqual(1 + 6);
      const after = x.visits.length;
      await x.economy.visit(PID);
      await x.economy.refresh(PID);
      expect(x.visits, 'expected the day done: no further visit').toHaveLength(after);
    });
  }

  it('device clock 2 min behind: the server\'s period shows until the device\'s own reset sends the visit', async () => {
    const x = await skewed('behind', -2 * MIN, MIN);
    await x.economy.visit(PID);
    x.r.advance(2 * MIN);   // the server is past midnight, the device is not
    await x.economy.refresh(PID);
    expect(x.visits, 'expected no visit while the device still says the old day').toHaveLength(1);
    expect(daily(x.quests)).toBe('2026-11-19');
    x.r.advance(2 * MIN);   // the device passes midnight: its clock reset sends the visit
    await x.economy.visit(PID);
    expect(x.visits).toHaveLength(2);
    expect(daily(x.quests)).toBe('2026-11-20');
  });

  it('a visit answered 429 or 503 is tried once per trigger, then not before its wait', async () => {
    for (const status of [429, 503]) {
      const r = await economyRig({ economyLive: true, startAt: THURSDAY });
      const fresh = activateQuests(undefined, { profileId: PID, now: r.now(), zone: ZONE, inventory, intentional: false }).state;
      const a = await holder(r, `busy-${status}`, fresh), visits: string[] = [];
      const economy = economyOf(r, a, { visits, visitStatus: status });
      await economy.visit(PID);
      expect(visits, `expected one attempt for the activation (${status})`).toHaveLength(1);
      await economy.refresh(PID);
      await economy.visit(PID);
      expect(visits, `expected no attempt before the wait (${status})`).toHaveLength(1);
      r.advance(30_000);
      await economy.visit(PID);
      expect(visits, `expected one attempt for the next trigger after the wait (${status})`).toHaveLength(2);
    }
  });
});
