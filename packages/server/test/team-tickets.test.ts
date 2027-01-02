import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROUTES, type MatchStoredRules, type MatchTeamRules, type VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION, MOVES_STANDARD, TEAM_VERSION, encodeInputBody } from '@wobble/shared/match';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { resimulate } from '../../../src/profile/canonical-match';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, Place } from '../../../src/sim/types';
import { advanceProgress } from '../src/achievement-progress';
import type { AppDeps } from '../src/app';
import { bookingsOf } from '../src/ledger';
import type { StoredTicket } from '../src/match-store';
import { memoryWorld } from '../src/memory-world';
import { memoryPlaytestSetStore } from '../src/playtest-sets';
import { memoryPlaytestStore } from '../src/playtest-store';
import { questCreditOf, type QuestDocs } from '../src/quest-ledger';
import { authDeps, DECLARED, login, resultUrl, startUrl, TICKETS } from './match-http';
import { profileBody, statsBody, ZONE } from './quest-fixtures';
import { ticket } from './quest-ledger-contract';
import { testApp } from './test-app';

type Bots = [boolean, boolean, boolean, boolean];
const PLACES = [0, 1, 2, 3] as const, SEED = 7;
/** One person at `own`, and more people at `others`. */
const lineUp = (own: Place, others: readonly number[] = []): MatchTeamRules => ({ v: TEAM_VERSION, own, bots: PLACES.map(p => p !== own && !others.includes(p)) as Bots });
const modeOf = (team: MatchTeamRules) => team.bots.filter(b => !b).length === 1 ? 'bot' as const : '2p' as const;
const rulesOf = (team: MatchTeamRules, over: object = {}) => ({ mode: modeOf(team), custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 as const, moves: MOVES_STANDARD, team, ...over });

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
type Four = [InputFrame, InputFrame, InputFrame, InputFrame];
/** A whole match in which every person presses at random (`idle`: nobody presses anything), as the client would send it; `ticks` cuts it short. */
function played(team: MatchTeamRules, { idle = false, level = 2, ticks = 0 } = {}) {
  const hand = seededRng(11), press = (): InputFrame => {
    const jumpPressed = hand.next() < .08;
    return { ...IDLE, axis: Math.round((hand.next() * 2 - 1) * 8) / 8, jump: jumpPressed || hand.next() < .3, jumpPressed, ...(hand.next() < .3 && { crouch: true }), ...(hand.next() < .05 && { dive: true }) };
  };
  const frames = Array.from({ length: ticks || 40_000 }, () => PLACES.map(p => idle || team.bots[p] ? IDLE : press()) as Four);
  const o = resimulate({ seed: SEED, initialFrame: 0, rules: { ...rulesOf(team), level } as never, frames });
  return { o, log: { body: encodeInputBody(frames.slice(0, o.ticks)), length: o.ticks, checksum: o.checksum >>> 0 }, ms: Math.ceil(o.ticks / 60 * 1000) + 1000 };
}

const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const c of closers.splice(0)) await c(); });
async function setup() {
  let now = Date.UTC(2026, 6, 1, 12);
  const { store, auth: authStore } = memoryWorld(() => now), auth = authDeps(authStore, () => now), issued = vi.spyOn(store.matches, 'issue');
  const app = await testApp({ store, ...auth.deps, playtest: { store: memoryPlaytestStore(), sets: memoryPlaytestSetStore(MOVES_STANDARD) }, matches: { enabled: true, sweepMs: 0, newSeed: () => SEED, limits: { issueJoinPerMinute: 100, submitPerMinute: 100, maxOpenTickets: 100 } } } as AppDeps);
  closers.push(() => app.close());
  const a = await login(app, store, auth.token, 'team');
  const post = (url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
  const local = ['p1', 'p2'].flatMap(id => [{ key: `profile:${id}`, body: profileBody(id), updatedAt: now }, { key: `stats:${id}`, body: statsBody(id, ZONE), updatedAt: now }]);
  expect((await post(ROUTES.accountSavesSelect.path, { local, accountRevision: 0, deviceRevision: read.json<{ device: { revision: number } }>().device.revision, choice: 'local' })).statusCode).toBe(200);
  const ask = (team: MatchTeamRules, over: object = {}, rules: object = {}) => {
    const mode = modeOf(team);
    return post(TICKETS, { version: CANONICAL_VERSION, declared: DECLARED, mode, level: 2, rules: rulesOf(team, rules), ...(mode === 'bot' ? { profileId: 'p1' } : { profiles: ['p1', null] }), ...over });
  };
  const account = () => issued.mock.calls[0]![0].accountId;
  return {
    post, ask, advance: (ms: number) => { now += ms; },
    /** A ticket whose match started and has run for `ms`. */
    async open(team: MatchTeamRules, ms: number, over: object = {}): Promise<string> {
      const res = await ask(team, over), { id } = res.json<{ id: string }>();
      expect(res.statusCode).toBe(201);
      expect((await post(startUrl(id), {})).statusCode).toBe(200);
      now += ms;
      return id;
    },
    booked: async () => (await store.ledger.entries(account())).filter(e => e.source === 'match'),
    balance: () => store.ledger.balance(account(), 'p1'),
    counters: async () => (await store.achievements.progress(account(), 'p1')).progress?.counters,
    quests: () => store.quests.state(account(), 'p1'),
  };
}

describe('the ticket of a match of two against two (#3327)', () => {
  it('is issued for the player at each place, alone or with guests, and names the line-up', async () => {
    const r = await setup();
    for (const own of PLACES) for (const others of [[], [(own + 2) % 4], [(own + 1) % 4], [(own + 1) % 4, (own + 2) % 4], PLACES.filter(p => p !== own)]) {
      const team = lineUp(own, others), res = await r.ask(team);
      expect([res.statusCode, res.json<{ rules: MatchStoredRules }>().rules], JSON.stringify(team)).toEqual([201, expect.objectContaining({ mode: modeOf(team), team, moves: MOVES_STANDARD })]);
    }
  });

  const one = lineUp(2), two = lineUp(2, [1]);
  it.each<[string, MatchTeamRules, object, object]>([
    ['a place a bot plays', { ...one, own: 0 }, {}, {}],
    ['no place', { v: one.v, bots: one.bots }, {}, {}],
    ['a place that does not exist', { ...one, own: 4 as 3 }, {}, {}],
    ['four bots', { ...one, bots: [true, true, true, true] }, { mode: 'bot', profileId: 'p1', profiles: undefined }, { mode: 'bot' }],
    ['another version of the rules', { ...one, v: TEAM_VERSION + 1 }, {}, {}],
    ['a friend in a bot match', two, { mode: 'bot', profileId: 'p1', profiles: undefined }, { mode: 'bot' }],
    ['one person in a local match', one, { mode: '2p', profileId: undefined, profiles: ['p1', null] }, { mode: '2p' }],
    ['an online match', two, { mode: 'online', profileId: 'p1', profiles: undefined }, { mode: 'online' }],
    ['a second profile', two, { profiles: ['p1', 'p2'], declared1: DECLARED }, {}],
    ['Turbo', one, {}, { turbo: true }],
    ['three sets', one, {}, { setsMode: 3 }],
    ['Custom rules', one, {}, { custom: { ...CUSTOM_DEFAULT, on: true, points: 1 } }],
    ['other rules behind the switch', one, {}, { custom: { ...CUSTOM_DEFAULT, points: 1 } }],
    ['no moves', one, {}, { moves: undefined }],
    ['the moves of version 1', one, {}, { moves: 1 }],
    ['other numbers', one, {}, { moves: { ...MOVES_STANDARD, spikePower: 1.2 } }],
    ['a career opponent', one, { career: 'kiki' }, {}],
    ['a Bonus Run', one, {}, { run: { v: 1, step: 1, picks: [] } }],
  ])('is refused for %s', async (_name, team, over, rules) => {
    expect((await (await setup()).ask(team, over, rules)).json()).toEqual({ error: 'invalid-ticket' });
  });
});

describe('the result of a match of two against two (#3327)', () => {
  it.each(PLACES)('is played again and booked for the player at place %i', async own => {
    const r = await setup(), m = played(lineUp(own)), id = await r.open(lineUp(own), m.ms), side = own & 1, { stats, ...state } = m.o.state, points = state.setScores[0]![side]!;
    const res = await r.post(resultUrl(id), m.log), v = res.json<{ status: string; result: VerifiedResult }>();
    expect([res.statusCode, v.status]).toEqual([200, 'accepted']);
    expect(v.result).toMatchObject({ winner: m.o.finish!.winner, sets: state.sets, touches: stats.touches, smashes: stats.smashes, places: stats.places });
    const won = m.o.finish!.winner === side;
    expect(await r.counters()).toMatchObject({ games: 1, wins: won ? 1 : 0, points, touches: stats.places!.touches[own], smashes: stats.places!.smashes[own] });
    const [row, ...more] = await r.booked();
    expect(more).toEqual([]);
    expect(row!.gold).toBeGreaterThan(0);
    expect(row!.xp).toBeGreaterThan(0);
    expect((await r.quests())!.settlementSequence).toBe(1);
  });

  it.each([[2, true], [3, true], [4, false]])('books one profile once with %i people on the device (nobody pressed a key: %s)', async (people, idle) => {
    const team = lineUp(3, [0, 1, 2].slice(0, people - 1)), r = await setup(), m = played(team, { idle }), id = await r.open(team, m.ms);
    expect((await r.post(resultUrl(id), m.log)).json()).toMatchObject({ status: 'accepted' });
    const rows = await r.booked();
    expect(rows.map(e => e.profileId)).toEqual(['p1']);
    expect(rows[0]!.xp).toBeGreaterThan(0);
    expect(await r.counters()).toMatchObject({ games: 1 });
  });

  it('pays once however often and however parallel the log comes, and never for a second log', async () => {
    const team = lineUp(2), r = await setup(), m = played(team), id = await r.open(team, m.ms);
    const all = await Promise.all([1, 2, 3, 4].map(() => r.post(resultUrl(id), m.log)));
    for (const res of all) expect(res.json()).toMatchObject({ status: 'accepted' });
    const after = { rows: await r.booked(), balance: await r.balance(), counters: await r.counters(), quests: await r.quests() };
    expect(after.rows).toHaveLength(1);
    expect((await r.post(resultUrl(id), m.log)).json()).toMatchObject({ status: 'accepted' });
    const cut = played(team, { ticks: 3000 });
    expect((await r.post(resultUrl(id), { ...cut.log, giveUp: { seat: 0 } })).json()).toEqual({ error: 'ticket-used' });
    expect({ rows: await r.booked(), balance: await r.balance(), counters: await r.counters(), quests: await r.quests() }).toEqual(after);
  });

  it('refuses inputs at the place of a bot, a wrong checksum and a log of two places, and pays nothing', async () => {
    const team = lineUp(3), r = await setup(), m = played(team), id = await r.open(team, m.ms);
    expect((await r.post(resultUrl(id), { ...m.log, body: m.log.body.replace(/^/, 'F4,').replace(/,[^,]*$/, '') })).json()).toEqual({ error: 'invalid-log' });
    const first = m.log.body.split(',')[0]!, bot = ['F4', ...first.split('/').slice(1)].join('/');
    expect((await r.post(resultUrl(id), { ...m.log, body: m.log.body.replace(first, bot) })).json()).toEqual({ error: 'invalid-log' });
    expect(await r.booked()).toEqual([]);
    expect((await r.post(resultUrl(id), { ...m.log, checksum: m.log.checksum ^ 1 })).json()).toMatchObject({ status: 'rejected', reason: 'checksum' });
    expect(await r.booked()).toEqual([]);
  });

  it('refuses a log of four places on any other ticket', async () => {
    const r = await setup(), m = played(lineUp(3));
    for (const moves of [undefined, MOVES_STANDARD]) {
      const res = await r.ask(lineUp(3), {}, { team: undefined, moves }), { id } = res.json<{ id: string }>();
      await r.post(startUrl(id), {}); r.advance(m.ms);
      expect((await r.post(resultUrl(id), m.log)).json()).toEqual({ error: 'invalid-log' });
    }
    expect(await r.booked()).toEqual([]);
  });

  it.each([[lineUp(3), 1], [lineUp(2), 0], [lineUp(3, [1]), 1], [lineUp(0, [1, 2]), null]] as const)('takes a give-up of the side the people stand on only (%o)', async (team, giver) => {
    const m = played(team, { ticks: 2400 });
    expect(m.o.finish).toBeNull();
    for (const seat of [0, 1, null]) {
      const r = await setup(), id = await r.open(team, m.ms);
      const v = (await r.post(resultUrl(id), { ...m.log, giveUp: { seat } })).json();
      if (seat !== giver) { expect(v).toMatchObject({ status: 'rejected', reason: 'no-finish' }); expect(await r.booked()).toEqual([]); continue; }
      expect(v).toMatchObject({ status: 'accepted', result: { ending: 'giveup', giver } });
      expect(await r.booked()).toHaveLength(1);
      expect((await r.counters())?.games ?? 0).toBe(modeOf(team) === 'bot' ? 1 : 0);   // as in a match of one against one
      expect((await r.counters())?.wins ?? 0).toBe(0);
    }
  });

  it('leaves a playtest out of quests and achievements as before', async () => {
    const r = await setup(), team = lineUp(2), frames = Array.from({ length: 60_000 }, () => [IDLE, IDLE] as [InputFrame, InputFrame]), rules = { ...rulesOf(team), team: undefined };
    const o = resimulate({ seed: SEED, initialFrame: 0, rules: { ...rules, level: 2 } as never, frames });
    const res = await r.ask(team, {}, { team: undefined }), { id } = res.json<{ id: string }>();
    await r.post(startUrl(id), {}); r.advance(20 * 60_000);
    expect((await r.post(resultUrl(id), { body: encodeInputBody(frames.slice(0, o.ticks)), length: o.ticks, checksum: o.checksum >>> 0 })).json()).toMatchObject({ status: 'accepted' });
    expect(await r.booked()).toHaveLength(1);
    expect(await r.counters()).toBeUndefined();
    expect((await r.quests())?.settlementSequence ?? 0).toBe(0);
  });
});

describe('what a match of two against two counts for (#3327)', () => {
  const AT = Date.UTC(2026, 6, 1, 12);
  const places = { touches: [11, 12, 13, 14] as [number, number, number, number], smashes: [3, 4, 5, 6] as [number, number, number, number] };
  const court = (winner: 0 | 1, over: Partial<VerifiedResult> = {}): VerifiedResult => ({
    ticketId: 't', mode: 'bot', version: CANONICAL_VERSION, winner, score: [25, 19], sets: winner ? [0, 1] : [1, 0], setScores: [winner ? [19, 25] : [25, 19]], touches: [24, 26], smashes: [8, 10], places,
    longest: 9, deficits: [6, 2], faults: [0, 1], ticks: 9000, playSeconds: 150, checksum: 1, ...over,
  });
  /** The same match as one against one sees it: the player on the left, with what they did themselves. */
  const asPair = (r: VerifiedResult, own: Place): VerifiedResult => {
    const { places: _four, ...pair } = r, right = own & 1, turn = <T>([a, b]: readonly [T, T]): [T, T] => right ? [b, a] : [a, b], mine = (n: number, all: readonly [number, number]): [number, number] => [n, turn(all)[1]];
    return { ...pair, winner: right ? (r.winner ? 0 : 1) : r.winner, score: turn(r.score), sets: turn(r.sets), setScores: r.setScores.map(s => turn(s)), touches: mine(places.touches[own], r.touches!), smashes: mine(places.smashes[own], r.smashes),
      deficits: turn(r.deficits!), faults: turn(r.faults!), ...(r.giver == null ? {} : { giver: right ? (r.giver ? 0 : 1) : r.giver }) };
  };
  const stored = (own: Place | null, others: readonly number[], profileId = 'p1', mode: 'bot' | '2p' = others.length ? '2p' : 'bot'): StoredTicket => {
    const t = ticket('t', mode, profileId, AT), rules = own === null ? t.rules : { ...t.rules, ...rulesOf(lineUp(own, others)), mode, level: 2 };
    return { ...t, accountId: 'a', opponentAccountId: null, opponentProfileId: null, opponentDeclared: null, event: null, career: null, rules: { ...rules, level: 2 } } as unknown as StoredTicket;
  };
  const docs: QuestDocs = { zone: ZONE, inventory: { colors: ['Grün'], items: ['plain', 'headband:gold'], balls: ['ball:white'] } } as unknown as QuestDocs;
  /** Enough profiles that each kind of daily and weekly quest is on some board. */
  const PROFILES = Array.from({ length: 40 }, (_, n) => `q${n}`);
  const ENDS: [string, VerifiedResult][] = [['a win of the left', court(0)], ['a win of the right', court(1)]];

  it.each(ENDS)('pays and counts like a match of one against one: %s', (_name, r) => {
    for (const own of PLACES) for (const others of [[], [(own + 1) % 4]]) {
      const team = stored(own, others), pair = stored(null, others), twin = asPair(r, own), where = `place ${own}, guests ${others.join()}`;
      expect(bookingsOf(team, r, () => null, AT), where).toEqual(bookingsOf(pair, twin, () => null, AT));
      expect(advanceProgress(null, team, 0, r, null, false), where).toEqual(advanceProgress(null, pair, 0, twin, null, false));
      const boards = new Map<string, number>();
      for (const id of PROFILES) {
        const credit = questCreditOf(null, stored(own, others, id), 0, r, docs, AT);
        expect(credit, where).toEqual(questCreditOf(null, stored(null, others, id), 0, twin, docs, AT));
        for (const q of credit!.state.daily.quests) boards.set(q.typeId, Math.max(boards.get(q.typeId) ?? 0, q.progress));
      }
      // Not vacuous: the board with touches moved by the own ones, and the quest against a bot only when nobody else played along.
      expect(boards.get('D03'), where).toBe(places.touches[own]);
      expect(boards.get('D04')! > 0, where).toBe(others.length === 0);
    }
  });

  it('pays a give-up like one of one against one', () => {
    for (const own of PLACES) {
      const giver = (own & 1) as 0 | 1, r = court(giver ? 0 : 1, { ending: 'giveup', giver, score: [7, 9], sets: [0, 0], setScores: [] });
      expect(bookingsOf(stored(own, []), r, () => null, AT)).toEqual(bookingsOf(stored(null, []), asPair(r, own), () => null, AT));
      expect(advanceProgress(null, stored(own, []), 0, r, null, false)).toEqual(advanceProgress(null, stored(null, []), 0, asPair(r, own), null, false));
    }
  });

  it('pays two people against two bots as a match against bots, which leaves the streak alone', () => {
    const r = court(0), pay = (t: StoredTicket, res = r) => bookingsOf(t, res, () => null, AT).flatMap(b => b.entries).find(e => e.source === 'match')!;
    const level = (t: StoredTicket, n: number): StoredTicket => ({ ...t, rules: { ...t.rules, level: n } });
    const easy = pay(level(stored(0, [2]), 0)), hard = pay(level(stored(0, [2]), 2)), people = pay(level(stored(0, [1]), 0));
    expect(easy.gold).toBeLessThan(people.gold);
    expect(hard.gold).toBeGreaterThan(easy.gold);
    expect(easy).toMatchObject({ gold: pay(level(stored(null, [], 'p1', 'bot'), 0), asPair(r, 0)).gold });
  });
});
