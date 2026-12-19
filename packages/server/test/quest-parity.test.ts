import { memoryWorld } from '../src/memory-world';
import { describe, expect, it } from 'vitest';
import { MATCH_TICKET_TTL_MS, type MatchDeclared, type MatchTicketMode, type VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { DEFAULT_ENDINGS, encodeTrail, type SeatEnd } from '../src/match-endings';
import type { Outcome } from '../src/match-store';
import { accountHarness } from './account-saves-contract';
import { ZONE, finishedOf, profileBody } from './quest-fixtures';
import { createQuestService } from '../../../src/app/quest-service';
import { questDepartureResult } from '../../../src/app/quest-context';
import { questInventory } from '../../../src/profile/quest-inventory';
import { newProfileStats } from '../../../src/profile/model';
import { decodeProfiles } from '../../../src/storage/profile-codec';
import { encodeStats } from '../../../src/storage/stats-codec';
import { COLOR_NAMES, FREE_COLORS } from '../../../src/data/colors';
import { colorItemId } from '../../../src/data/items';
import type { QuestState } from '../../../src/config/quests';
import type { ProfileStats } from '../../../src/config/types';

// AC-4 of #1345: the client's quest service and the server run one week of visits and matches for the same profile, zone and
// inventory on one clock, and end with the same quests, the same progress and the same paid receipts and gold. Since #1408 both
// pay at the claim: the player claims each quest as soon as it is ready, on the client and on the server.
const V = CANONICAL_VERSION, H = 3_600_000;
/** Monday 2026-11-16 00:00 in Berlin (UTC+1). */
const MONDAY = Date.UTC(2026, 10, 15, 23);
const CUSTOM_OFF = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
const CUSTOM_GRAVITY = { ...CUSTOM_OFF, on: true, gravity: 1.4 };
const declared: MatchDeclared = { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-16', weekly: '2026-11-16' } };
const boards = (s: QuestState | null | undefined) => s && { daily: s.daily, weekly: s.weekly };

type Step =
  | { kind: 'visit'; at: number }
  | { kind: 'match'; at: number; settleAt: number; mode: MatchTicketMode; custom?: typeof CUSTOM_OFF; level?: number; won: boolean; ending?: 'afk'; giveUp?: GiveUpAt; departure?: Departure };
/** An online early end (#2694: a give-up, a leave or a lost connection all verify as `departure`): where it stops, and which seat stays and wins. This device is seat 0. */
type Departure = { at: GiveUpAt; winner: 0 | 1 };
/** Where a local give-up (#2410) stops the match: in the running set or in a set break. Before the first point nothing is given up. */
type GiveUpAt = 'mid' | 'break';

const result = (id: string, mode: MatchTicketMode, won: boolean, ending?: 'afk'): VerifiedResult => ({
  ticketId: id, mode, version: V, winner: won ? 0 : 1, score: won ? [15, 9] : [9, 15], sets: won ? [1, 0] : [0, 1], setScores: [won ? [15, 9] : [9, 15]],
  smashes: [4, 2], touches: [41, 37], ticks: 100, playSeconds: 120, checksum: 123, ...(ending ? { ending } : {}),
});
const GIVE_UP_STATE: Record<GiveUpAt, Pick<VerifiedResult, 'score' | 'sets' | 'setScores'>> = {
  mid: { score: [6, 9], sets: [1, 0], setScores: [[15, 11]] }, break: { score: [15, 11], sets: [1, 0], setScores: [[15, 11]] }
};
const giveUpResult = (id: string, mode: MatchTicketMode, at: GiveUpAt): VerifiedResult => ({
  ticketId: id, mode, version: V, winner: 1, ...GIVE_UP_STATE[at], smashes: [4, 2], touches: [41, 37], ticks: 100, playSeconds: 120, checksum: 123, ending: 'giveup', giver: 0,
});
const departureResult = (id: string, d: Departure): VerifiedResult => ({
  ticketId: id, mode: 'online', version: V, winner: d.winner, ...GIVE_UP_STATE[d.at], smashes: [4, 2], ticks: 100, playSeconds: 120, checksum: 123, ending: 'departure',   // no touches: a departure result carries none
});
const seatEnd = (): SeatEnd => {
  const lk = (n: number) => { const b = Buffer.alloc(16); b.writeUInt32LE(n >>> 0); return b; };
  return { at: 200, length: 100, checksum: 123, finished: true, trail: encodeTrail([1030, 1060, 1090]), chain: Buffer.concat([1, 2, 3].map(k => lk(1000 + k * 30))).toString('base64'), events: [],
    end: { tick: 100, checksum: 123, evidence: { sets: [1, 0], score: [15, 9], setScores: [[15, 9]] }, smashes: [4, 2], playSeconds: 120, lastActive: [90, 95] } };
};

/** One week: daily visits, bot wins and a loss, a custom match, a match over midnight, an online win and an AFK end. */
const WEEK: Step[] = [
  { kind: 'visit', at: MONDAY + 9 * H },
  { kind: 'match', at: MONDAY + 10 * H, settleAt: MONDAY + 10 * H + 300_000, mode: 'bot', level: 2, won: true },
  { kind: 'match', at: MONDAY + 11 * H, settleAt: MONDAY + 11 * H + 300_000, mode: 'bot', level: 0, won: false },
  { kind: 'match', at: MONDAY + 12 * H, settleAt: MONDAY + 12 * H + 300_000, mode: 'bot', level: 1, won: true, custom: CUSTOM_GRAVITY },
  { kind: 'visit', at: MONDAY + 33 * H },
  { kind: 'match', at: MONDAY + 47 * H + 58 * 60_000, settleAt: MONDAY + 48 * H + 3 * 60_000, mode: 'bot', level: 1, won: true },
  { kind: 'visit', at: MONDAY + 57 * H },
  { kind: 'match', at: MONDAY + 58 * H, settleAt: MONDAY + 58 * H + 300_000, mode: 'online', level: 1, won: true },
  { kind: 'match', at: MONDAY + 59 * H, settleAt: MONDAY + 59 * H + 300_000, mode: 'bot', level: 1, won: true, ending: 'afk' },
  { kind: 'visit', at: MONDAY + 81 * H },
  { kind: 'match', at: MONDAY + 82 * H, settleAt: MONDAY + 82 * H + 300_000, mode: 'bot', level: 2, won: true },
  { kind: 'visit', at: MONDAY + 105 * H },
];

/** Runs the client's quest service on `steps`: a visit is an intentional activation, a match is start, then settle (or abandon). */
async function client(pid: string, inventory: string[], steps: Step[]): Promise<{ stats: ProfileStats; paid: string[] }> {
  let now = MONDAY;
  const stats = newProfileStats(), inv = questInventory(decodeProfiles(JSON.stringify([profileBody(pid, inventory)]), null, () => pid).profiles[0]!);
  const svc = createQuestService({
    getStats: id => (id === pid ? stats : undefined), inventory: () => inv, activeProfileId: () => pid, now: () => now, zone: () => ZONE,
    saveStats: async () => ({ ok: true }), schedule: () => () => {}, reportSave: () => {},
  });
  // The client retires a past period once its credit is durable: its paid quests come from its credit events. Since #1408 the client
  // pays at the claim button; this player claims every quest as soon as it is ready, as the server run below does.
  const paid = new Set<string>(), claims: Promise<number>[] = [];
  svc.subscribe(e => {
    if (e?.kind === 'ready') for (const id of e.instanceIds) claims.push(svc.claim(pid, id));
    if (e?.kind === 'credit') for (const id of e.instanceIds) paid.add(`quest:${id}`);
  });
  const claimAll = async (): Promise<void> => { while (claims.length) await claims.shift(); };
  for (const s of steps) {
    now = s.at;
    if (s.kind === 'visit') { await svc.activate(pid, true); await claimAll(); continue; }
    const custom = s.custom ?? CUSTOM_OFF;
    svc.start([{ matchId: `m${s.at}`, profileId: pid, side: 0, rules: { mode: s.mode, custom, turbo: false, setsMode: 1 },
      ...(s.mode === 'bot' ? { botLevel: s.level ?? 1 } : {}), loadout: { color: declared.loadout.color, items: [declared.loadout.skin], ball: declared.loadout.ball } }]);
    now = s.settleAt;
    // The client settles quests only on a played game over; an AFK end leaves the match unsettled.
    if (s.ending === 'afk') { svc.abandon(); continue; }
    if (s.giveUp) {
      // The client's own quest result of a give-up (`questGiveUpResult`): the running set is 0-0 during a set break.
      const g = giveUpResult('x', s.mode, s.giveUp), open: [number, number] = s.giveUp === 'break' ? [0, 0] : [g.score[0], g.score[1]];
      await svc.settle({ endKind: 'giveup', winner: 1, setScores: g.setScores, open, touches: g.touches!, smashes: g.smashes });
      await claimAll();
      continue;
    }
    if (s.departure) {
      // The client's own quest result of an online early end (`questDepartureResult`), from the evidence its game read at the end.
      const d = departureResult('x', s.departure);
      await svc.settle(questDepartureResult({ kind: 'departure', id: 'x:departure', winner: d.winner, evidence: { sets: d.sets, score: d.score, setScores: d.setScores } }, { smashes: d.smashes }));
      await claimAll();
      continue;
    }
    const r = result('x', s.mode, s.won);
    await svc.settle({ endKind: 'normal', winner: r.winner, setScores: r.setScores, touches: r.touches!, smashes: r.smashes });
    await claimAll();
  }
  return { stats, paid: [...paid].sort() };
}

/** Runs the server on `steps`: visits through the quest store, matches as tickets settled with their verified results. */
async function server(pid: string, inventory: string[], steps: Step[], zoneDoc: QuestState) {
  const { store, auth } = memoryWorld();
  const f = await accountHarness(store, auth), m = f.store.matches;
  const deviceRevision = (await f.store.accounts.read(f.proof, f.device)).device.revision;
  const st = { ...newProfileStats(), quests: zoneDoc };
  await f.store.accounts.select(f.proof, f.device, { local: [{ key: `profile:${pid}`, body: profileBody(pid, inventory), updatedAt: 1 }, { key: `stats:${pid}`, body: JSON.parse(encodeStats(st)) as unknown, updatedAt: 1 }], accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
  const opponent = await f.other(), device = await f.store.createDevice('guest-parity');
  let n = 0, r = 0;
  /** Claims every quest the server shows as finished at `at`; one of a past period is refused (lost at its reset, #1408). */
  const claimAll = async (at: number): Promise<void> => {
    for (const q of finishedOf(await f.store.quests.state(f.proof.accountId, pid))) await f.store.quests.claim(f.proof, f.device, { profileId: pid, questId: q.id, requestId: `c${r++}`, at });
  };
  for (const s of steps) {
    if (s.kind === 'visit') { expect(await f.store.quests.visit(f.proof, f.device, pid, s.at)).toBe('ok'); await claimAll(s.at); continue; }
    const id = `t${n++}`, custom = s.custom ?? CUSTOM_OFF;
    await m.issue(f.proof, f.device, { id, profileId: pid, declared, mode: s.mode, rules: { mode: s.mode, custom, turbo: false, setsMode: 1, level: s.level ?? 1 }, seed: 5, initialFrame: 0, version: V, issuedAt: s.at, expiresAt: s.at + MATCH_TICKET_TTL_MS, ranked: false }, 20);
    const outcome: Outcome = { ok: true, result: s.giveUp ? giveUpResult(id, s.mode, s.giveUp) : s.departure ? departureResult(id, s.departure) : result(id, s.mode, s.won, s.ending), end: s.mode === 'online' ? seatEnd() : null };
    const commit = (proof: typeof f.proof, dev: string) => m.commit(proof, dev, id, { digest: Buffer.alloc(32, 1), now: s.settleAt, serverVersion: V, outcome, length: 100, endings: DEFAULT_ENDINGS });
    if (s.mode === 'online') {
      await m.join(opponent, device, id, { now: s.at, clock: () => s.at, version: V, serverVersion: V, profileId: null, declared });
      await commit(opponent, device);
    }
    expect(await commit(f.proof, f.device)).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
    await claimAll(s.settleAt);
  }
  const paid = (await f.store.ledger.entries(f.proof.accountId)).filter(e => e.source === 'quest');
  return { state: await f.store.quests.state(f.proof.accountId, pid), receipts: paid.map(e => e.ticketId).sort(), gold: paid.reduce((g, e) => g + e.gold, 0) };
}

/** #2587: Custom matches that each hold a non-mild value (no other quest counts them): the points quests count them on both sides alike. */
const CUSTOM_MATRIX: Step[] = [
  ['bot', { ...CUSTOM_OFF, on: true, gravity: 1.4 }], ['bot', { ...CUSTOM_OFF, on: true, gravity: 0.55 }], ['bot', { ...CUSTOM_OFF, on: true, points: 5, sets: 3 }],
  ['online', { ...CUSTOM_OFF, on: true, gravity: 0.7, speed: 1.5, net: 0.7, jump: 1.6, catchup: true }], ['bot', { ...CUSTOM_OFF, on: true, points: 21, speed: 1.25, gravity: 1.4 }],
  ['bot', { ...CUSTOM_OFF, on: true, bounce: 1.5, blob: 1.2, golden: true, deuce: false }],
].map(([mode, custom], n) => ({ kind: 'match', at: MONDAY + (10 + n) * H, settleAt: MONDAY + (10 + n) * H + 300_000, mode, custom, level: 1, won: n % 2 === 0 }) as Step);

describe('server quests: parity over Custom matches with any rule values (#2587)', () => {
  const points = (s: QuestState) => [...s.daily.quests, ...s.weekly.quests].filter(q => q.typeId === 'D02' || q.typeId === 'W07');
  it('credits the points quests as the client does, for each Custom value', async () => {
    let counted = 0;
    for (const pid of ['p-alpha', 'p-beta', 'p-gamma', 'p-delta', 'p-eps', 'p-zeta', 'p-eta', 'p-theta']) {
      const c = await client(pid, [], CUSTOM_MATRIX);
      const quests = c.stats.quests as QuestState;
      const s = await server(pid, [], CUSTOM_MATRIX, quests);
      expect(boards(s.state), pid).toEqual(boards(quests));
      expect(s.receipts, pid).toEqual(c.paid);
      expect(s.gold, pid).toBe(c.stats.gold);
      counted += points(quests).reduce((n, q) => n + q.progress, 0);
    }
    // The matrix is not vacuous: some profile holds a points quest and the client counted its points in non-mild Custom matches.
    expect(counted).toBeGreaterThan(0);
  });
});

/** #2410: give-ups of bot matches settle the points, sets, touches and smashes only; no play, win or colour goal moves. */
const GIVE_UPS: Step[] = (['mid', 'break', 'mid', 'mid', 'break', 'mid'] as const).map((giveUp, n) =>
  ({ kind: 'match', at: MONDAY + (10 + n) * H, settleAt: MONDAY + (10 + n) * H + 300_000, mode: 'bot', level: n % 3, won: false, giveUp }) as Step);

describe('server quests: parity with the client over local give-ups (#2410)', () => {
  it('credits a give-up as the client does, with the running set read as 0-0 during a set break', async () => {
    let counted = 0;
    for (const pid of ['p-alpha', 'p-beta', 'p-gamma', 'p-delta', 'p-eps', 'p-zeta', 'p-eta', 'p-theta']) {
      const c = await client(pid, [], GIVE_UPS);
      const quests = c.stats.quests as QuestState;
      const s = await server(pid, [], GIVE_UPS, quests);
      expect(boards(s.state), pid).toEqual(boards(quests));
      expect(s.receipts, pid).toEqual(c.paid);
      expect(s.gold, pid).toBe(c.stats.gold);
      counted += [...(quests.daily.quests), ...(quests.weekly.quests)].reduce((n, q) => n + q.progress, 0);
    }
    // Not vacuous: some profile holds a quest the give-ups moved.
    expect(counted).toBeGreaterThan(0);
  });
});

/** #2694: online early ends. The leaving seat (the other seat wins) and the staying seat both count the points, sets and smashes; touches count 0. */
const DEPARTURES: Step[] = ([['mid', 1], ['break', 1], ['mid', 0], ['mid', 1], ['break', 0], ['mid', 0]] as const).map(([at, winner], n) =>
  ({ kind: 'match', at: MONDAY + (10 + n) * H, settleAt: MONDAY + (10 + n) * H + 300_000, mode: 'online', level: 1, won: winner === 0, departure: { at, winner } }) as Step);

describe('server quests: parity with the client over online early ends (#2694)', () => {
  it('credits a give-up, a leave and a lost connection as the client does, for the leaving and the staying seat', async () => {
    let counted = 0;
    for (const pid of ['p-alpha', 'p-beta', 'p-gamma', 'p-delta', 'p-eps', 'p-zeta', 'p-eta', 'p-theta']) {
      const c = await client(pid, [], DEPARTURES);
      const quests = c.stats.quests as QuestState;
      const s = await server(pid, [], DEPARTURES, quests);
      expect(boards(s.state), pid).toEqual(boards(quests));
      expect(s.receipts, pid).toEqual(c.paid);
      expect(s.gold, pid).toBe(c.stats.gold);
      counted += [...(quests.daily.quests), ...(quests.weekly.quests)].reduce((n, q) => n + q.progress, 0);
    }
    expect(counted).toBeGreaterThan(0);
  });
});

describe('server quests: parity with the client over one week (AC-4)', () => {
  for (const pid of ['p-alpha', 'p-beta', 'p-gamma', 'p-delta']) {
    it(`assigns and credits ${pid} as the client does`, async () => {
      const c = await client(pid, [], WEEK);
      const quests = c.stats.quests as QuestState;
      const s = await server(pid, [], WEEK, quests);
      expect(boards(s.state)).toEqual(boards(quests));
      // The match over Tuesday midnight may finish a quest of Tuesday's board: neither side pays it (#1408, lost at the reset).
      expect(s.receipts).toEqual(c.paid);
      expect(c.paid.length).toBeGreaterThan(1);
      expect(s.gold).toBe(c.stats.gold);
      expect(s.state!.zone).toBe(ZONE);
    });
  }

  it('can tell them apart: a client whose inventory the stored profile lacks draws other quests', async () => {
    const bought = COLOR_NAMES.filter(c => !FREE_COLORS.includes(c)).map(c => colorItemId(c));
    const differs = await Promise.all(Array.from({ length: 8 }, async (_, n) => {
      const pid = `p-shop${n}`, c = await client(pid, bought, WEEK.slice(0, 1));
      const s = await server(pid, [], WEEK.slice(0, 1), c.stats.quests as QuestState);
      return JSON.stringify(boards(s.state)) !== JSON.stringify(boards(c.stats.quests as QuestState));
    }));
    expect(differs.some(Boolean)).toBe(true);
  });
});
