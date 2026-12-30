import { memoryWorld } from '../src/memory-world';
import { afterEach, describe, expect, it } from 'vitest';
import { ECONOMY_VERSION, atSetBreak, newProfileStats, resimulate, settleSide } from '@wobble/shared/match';
import { weekendBonusAt } from '@wobble/shared';
import { MATCH_TICKET_TTL_MS, ROUTES, type VerifiedResult } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { decodeFrames, driveLog, encodeFrames, type ConformanceFixture } from '../../../tests/fixtures/conformance/conformance';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { TICKETS, authDeps, fixtureOf, login, logOf, matchMs, request, resultUrl, startUrl, submissionOf, type Account } from './match-http';
import { giveUpBase } from '../../../src/profile/economy';
import { settleGame } from '../../../src/profile/settle';
import { matchResultOf } from '../../../src/profile/canonical-match';
import { accountHarness } from './account-saves-contract';
import { ledgerContract, ticket } from './ledger-contract';
import { careerContract } from './career-contract';
import { ledgerPostContract } from './ledger-post-contract';
import { memoryLedgerStore, postEntries } from '../src/ledger';
import { issuedRow, type MemoryMatches } from '../src/match-store';

// The shadow ledger (#1343): every ticket the server settles as verified books its awards per (account, profile), with the
// client's own settlement rules. Nothing serves it yet; these tests read the store directly.
ledgerContract('memory', () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); });
ledgerPostContract('memory', async () => {
  const ledger = memoryLedgerStore(), accountId = 'acc-1';
  return {
    accountId,
    post: async rows => { ledger.post(accountId, 'p1', (entries, balance) => postEntries(undefined, entries, balance, rows)); },
    balance: async profileId => (await ledger.balance(accountId, profileId)) ?? { gold: 0, xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 },
    entries: () => ledger.entries(accountId),
  };
});
describe('memory ledger posting step', () => {
  it('writes no balance when every row is a repeat', () => {
    const ledger = memoryLedgerStore(), row = { ticketId: 'referral:1', requestId: 'referral/1', accountId: 'a', profileId: 'p1', source: 'referral' as const, gold: 300, xp: 0, economyVersion: 1, bookedAt: 1 };
    ledger.post('a', 'p2', () => ({ result: undefined, entries: [row] }));
    expect(ledger.post('a', 'p1', (entries, balance) => postEntries('done', entries, balance, [{ ...row, profileId: 'p1' }]))).toBe('done');
    expect(ledger.post('a', 'p1', (_entries, balance) => ({ result: balance }))).toBeNull();
  });
});
careerContract('memory', async (economy, epoch = true) => {
  const { store, auth } = memoryWorld(undefined, undefined, {}, economy);
  if (epoch) await store.cutover.open(50);
  return accountHarness(store, auth);
});

const DAY = 24 * 60 * 60_000;
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

async function setup() {
  let now = 10_000_000, seed = 1;
  const { store, auth: authStore } = memoryWorld(() => now);
  const auth = authDeps(authStore, () => now);
  const app = await testApp({ store, ...auth.deps, matches: { enabled: true, newSeed: () => seed, sweepMs: 0 } } as AppDeps);
  closers.push(() => app.close());
  const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  const account = async (name: string): Promise<Account & { id: string }> => {
    const a = await login(app, store, auth.token, name);
    const session = await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers });
    return { ...a, id: (session.json() as { accountId: string }).accountId };
  };
  const addProfile = async (a: Account, id: string): Promise<void> => {
    const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
    const doc = { key: `profile:${id}`, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now };
    const res = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ local: [doc], accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
    expect(res.statusCode).toBe(200);
  };
  /** Issues a ticket for `fx` on `profileId` and submits the fixture's log; the verdict's HTTP status. */
  const play = async (a: Account, fx: ConformanceFixture, profileId: string | null): Promise<{ status: number; id: string }> => {
    seed = fx.seed;
    const issued = await post(a, TICKETS, { ...request(fx), ...(profileId === null ? {} : { profileId }) });
    expect(issued.statusCode).toBe(201);
    const id = (issued.json() as { id: string }).id;
    expect((await post(a, startUrl(id), {})).statusCode).toBe(200);   // a local log counts from its start mark (#2706)
    now += matchMs(fx);   // a local log is bounded by the wall time since its ticket (#1497)
    return { status: (await post(a, resultUrl(id), submissionOf(fx))).statusCode, id };
  };
  return { store, account, addProfile, play, post, useSeed: (n: number) => { seed = n; }, advance: (ms: number) => { now += ms; } };
}

/** What the client's settlement leaves in a fresh profile after `fx` for `side`. */
function clientSettles(fx: ConformanceFixture, side: 0 | 1) {
  const outcome = resimulate({ seed: fx.seed, ...(fx.initialFrame === undefined ? {} : { initialFrame: fx.initialFrame }), rules: fx.rules, frames: decodeFrames(fx.frames) });
  const st = newProfileStats();
  settleSide(st, outcome, side, { hour: 12, inventory: [] });
  return { gold: st.gold, xp: st.xp, goldEarned: st.goldEarned ?? 0, rewardStreak: st.rewardStreak ?? 0, rewardLevel: st.rewardLevel ?? 1 };
}

describe('shadow ledger: a verified local ticket', () => {
  it('books the award of a settled bot ticket on the ticket profile, as the client settles it', async () => {
    const r = await setup(), a = await r.account('ledger-bot'), fx = fixtureOf('bot-hard-win');
    await r.addProfile(a, 'p1');
    const { status, id } = await r.play(a, fx, 'p1');
    expect(status).toBe(200);
    expect(await r.store.ledger.balance(a.id, 'p1')).toEqual(clientSettles(fx, 0));
    const entries = await r.store.ledger.entries(a.id);
    expect(entries.find(e => e.source === 'match')).toMatchObject({ ticketId: id, accountId: a.id, profileId: 'p1', economyVersion: ECONOMY_VERSION });
    expect(entries.reduce((n, e) => n + e.gold, 0)).toBe(clientSettles(fx, 0).gold);
    expect(entries.reduce((n, e) => n + e.xp, 0)).toBe(clientSettles(fx, 0).xp);
  });
});

describe('shadow ledger: a local give-up (#2410)', () => {
  /** The log of `fx` cut at `cut` frames: its own checksum, as the client sends the log of a paused match. */
  const cutOf = (fx: ConformanceFixture, cut: number) => {
    const frames = decodeFrames(fx.frames).slice(0, cut);
    const outcome = resimulate({ seed: fx.seed, ...(fx.initialFrame === undefined ? {} : { initialFrame: fx.initialFrame }), rules: fx.rules, frames });
    return { frames, outcome, submission: { ...logOf(frames), checksum: outcome.checksum >>> 0, giveUp: { seat: 0 as const } } };
  };

  it('books a match of a Bonus Run once: own points and smashes times the bot factor, no win, streak or level of a normal match (#2976)', async () => {
    const r = await setup(), a = await r.account('ledger-run'), seed = 21;
    await r.addProfile(a, 'p1');
    const rules = { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1, run: { v: 1, step: 4, picks: ['start', 'touch', 'second'] } } as unknown as ConformanceFixture['rules'];
    // The match before it in the run is won (#3118).
    (r.store.matches as MemoryMatches).seed({ ...issuedRow(a.id, { ...ticket('before', 'bot', 'p1'), rules: { ...ticket('before', 'bot', 'p1').rules, run: { v: 1, step: 3, picks: ['start', 'touch'] } } }, null), status: 'settled', result: { winner: 0 } as VerifiedResult });
    const log = driveLog(seed, rules, [2, null]), outcome = resimulate(log), s = outcome.state, own = s.setScores[0]![0] - 1;   // one point came with the bonus
    expect(outcome.finish).not.toBeNull(); expect(own).toBeGreaterThan(0);
    const fx = { seed, rules, frames: encodeFrames(log.frames), expected: { checksum: (outcome.checksum >>> 0).toString(16) } } as unknown as ConformanceFixture;
    const { status, id } = await r.play(a, fx, 'p1');
    expect(status).toBe(200);
    const paid = await r.store.ledger.balance(a.id, 'p1');
    expect(paid).toEqual({ gold: own, goldEarned: own, xp: own * 3 + s.stats.smashes[0], rewardStreak: 0, rewardLevel: 1 });
    // The same log again, as after a lost answer: the verdict stands and nothing is paid twice.
    const again = await r.post(a, resultUrl(id), submissionOf(fx));
    expect(again.statusCode).toBeLessThan(500);
    expect(await r.store.ledger.balance(a.id, 'p1')).toEqual(paid);
    expect((await r.store.ledger.entries(a.id)).filter(e => e.source === 'match')).toHaveLength(1);
  });

  it('books the partial reward of the points played, as the client settles a give-up, and no flat game XP', async () => {
    const r = await setup(), a = await r.account('ledger-giveup'), fx = fixtureOf('bot-hard-win');
    await r.addProfile(a, 'p1'); r.useSeed(fx.seed);
    const total = decodeFrames(fx.frames).length, cut = cutOf(fx, Math.floor(total * 0.75));
    expect(cut.outcome.finish).toBeNull();
    const s = cut.outcome.state, end = { sets: [s.sets[0], s.sets[1]] as [number, number], setScores: s.setScores, score: [s.score[0], s.score[1]] as [number, number], smashes: [s.stats.smashes[0], s.stats.smashes[1]] as [number, number] };
    const base = giveUpBase(end, 0, fx.rules, 'bot', fx.rules.level ?? 1, atSetBreak(end) ? [0, 0] : end.score);
    expect(base.xp + base.gold).toBeGreaterThan(0);
    // The client's settlement of the same give-up on a fresh profile.
    const st = newProfileStats();
    settleGame(st, { kind: 'giveup', name: '', side: 0, giver: 0, result: matchResultOf({ winner: 1, state: s, stats: s.stats }, { mode: 'bot', rules: fx.rules, botLevel: fx.rules.level ?? 1 }), base, full: true, counted: true }, { hour: 12, inventory: [] });
    // The ticket, then the cut log with the flag.
    const issued = await r.post(a, TICKETS, { ...request(fx), profileId: 'p1' });
    expect(issued.statusCode).toBe(201);
    const id = (issued.json() as { id: string }).id;
    await r.post(a, startUrl(id), {});
    r.advance(matchMs(fx));
    const res = await r.post(a, resultUrl(id), cut.submission);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'accepted', result: { ending: 'giveup', giver: 0, winner: 1, ticks: cut.frames.length } });
    expect(await r.store.ledger.balance(a.id, 'p1')).toMatchObject({ gold: st.gold, xp: st.xp });
    expect(st.xp).toBe(base.xp);
    const entries = await r.store.ledger.entries(a.id);
    expect(entries.every(e => e.source === 'match' || e.source === 'level')).toBe(true);
  });

  it('books a give-up that arrives after the ticket expired, once, with the same reward; a finished log stays expired (#2683)', async () => {
    const fx = fixtureOf('bot-hard-win'), cut = cutOf(fx, Math.floor(decodeFrames(fx.frames).length * 0.75));
    const book = async (name: string, wait: number) => {
      const r = await setup(), a = await r.account(name);
      await r.addProfile(a, 'p1'); r.useSeed(fx.seed);
      const id = ((await r.post(a, TICKETS, { ...request(fx), profileId: 'p1' })).json() as { id: string }).id;
      await r.post(a, startUrl(id), {});
      r.advance(wait);
      return { r, a, id };
    };
    // Thursday and Friday: no weekend bonus on either
    const inTime = await book('giveup-in-time', matchMs(fx)), late = await book('giveup-late', MATCH_TICKET_TTL_MS + matchMs(fx));
    for (const { r, a, id } of [inTime, late]) {
      const res = await r.post(a, resultUrl(id), cut.submission);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ status: 'accepted', result: { ending: 'giveup', giver: 0, winner: 1 } });
    }
    const balance = await late.r.store.ledger.balance(late.a.id, 'p1');
    expect(balance!.xp).toBeGreaterThan(0);
    expect(balance).toEqual(await inTime.r.store.ledger.balance(inTime.a.id, 'p1'));
    // a repeat reads the verdict, the full log of the same match is refused: one booking
    const rows = await late.r.store.ledger.entries(late.a.id);
    expect((await late.r.post(late.a, resultUrl(late.id), cut.submission)).statusCode).toBe(200);
    expect((await late.r.post(late.a, resultUrl(late.id), submissionOf(fx))).json()).toEqual({ error: 'ticket-used' });
    expect(await late.r.store.ledger.entries(late.a.id)).toEqual(rows);
    // a finished log is no give-up, with or without the flag
    const won = await book('win-late', MATCH_TICKET_TTL_MS + matchMs(fx));
    for (const body of [submissionOf(fx), { ...submissionOf(fx), giveUp: { seat: 0 } }]) {
      const res = await won.r.post(won.a, resultUrl(won.id), body);
      expect(res.statusCode).toBe(410);
      expect(res.json()).toEqual({ error: 'ticket-expired' });
    }
    expect(await won.r.store.ledger.entries(won.a.id)).toEqual([]);
  });

  it.each([
    { name: 'expires on a Friday, booked on the Saturday', issueAfter: 0, wait: 2 * DAY, factor: 1 },
    { name: 'expires on a Saturday, booked on the Monday', issueAfter: DAY, wait: 3 * DAY, factor: 2 },
  ])('a late give-up takes the weekend factor of the ticket expiry, which the device shows: $name (#2683)', async ({ issueAfter, wait, factor }) => {
    const fx = fixtureOf('bot-hard-win'), cut = cutOf(fx, Math.floor(decodeFrames(fx.frames).length * 0.75));
    const r = await setup();
    r.advance(issueAfter);   // the clock starts on a Thursday
    const a = await r.account('giveup-weekend');
    await r.addProfile(a, 'p1'); r.useSeed(fx.seed);
    const t = (await r.post(a, TICKETS, { ...request(fx), profileId: 'p1' })).json() as { id: string; expiresAt: number };
    await r.post(a, startUrl(t.id), {});
    r.advance(wait);
    expect((await r.post(a, resultUrl(t.id), cut.submission)).json()).toMatchObject({ status: 'accepted', result: { ending: 'giveup' } });
    // What the device settles and shows with the factor of the expiry (`reopen` in session-facade.ts).
    expect(weekendBonusAt(t.expiresAt).factor).toBe(factor);
    const s = cut.outcome.state, end = { sets: s.sets, setScores: s.setScores, score: s.score, smashes: s.stats.smashes };
    const st = newProfileStats();
    const { view } = settleGame(st, { kind: 'giveup', name: '', side: 0, giver: 0, result: matchResultOf({ winner: 1, state: s, stats: s.stats }, { mode: 'bot', rules: fx.rules, botLevel: fx.rules.level ?? 1 }),
      base: giveUpBase(end, 0, fx.rules, 'bot', fx.rules.level ?? 1, atSetBreak(end) ? [0, 0] : end.score), full: true, counted: true }, { hour: 12, inventory: [], weekendFactor: weekendBonusAt(t.expiresAt).factor });
    expect(await r.store.ledger.balance(a.id, 'p1')).toMatchObject({ gold: st.gold, xp: st.xp });
    const weekend = (await r.store.ledger.entries(a.id)).filter(e => e.source === 'weekend').map(e => [e.gold, e.xp]);
    expect(weekend).toEqual(factor === 1 ? [] : [[view!.weekendExtraGold, view!.weekendExtraXp]]);
  });

  it('refuses a give-up log with no point played: no verdict result, no ledger row, no game', async () => {
    const r = await setup(), a = await r.account('ledger-giveup-zero'), fx = fixtureOf('bot-hard-win');
    await r.addProfile(a, 'p1'); r.useSeed(fx.seed);
    const cut = cutOf(fx, 40);
    expect(cut.outcome.state.score).toEqual([0, 0]);
    expect(cut.outcome.state.sets).toEqual([0, 0]);
    const issued = await r.post(a, TICKETS, { ...request(fx), profileId: 'p1' });
    const id = (issued.json() as { id: string }).id;
    await r.post(a, startUrl(id), {});
    r.advance(matchMs(fx));
    const res = await r.post(a, resultUrl(id), cut.submission);
    expect(res.json()).toMatchObject({ status: 'rejected', reason: 'no-finish' });
    expect(await r.store.ledger.entries(a.id)).toEqual([]);
  });

  it('refuses the same cut log without the flag, and with a seat the mode does not allow', async () => {
    const r = await setup(), a = await r.account('ledger-giveup-refused'), fx = fixtureOf('bot-hard-win');
    await r.addProfile(a, 'p1'); r.useSeed(fx.seed);
    const cut = cutOf(fx, Math.floor(decodeFrames(fx.frames).length * 0.75));
    for (const giveUp of [undefined, { seat: 1 }, { seat: null }]) {
      const issued = await r.post(a, TICKETS, { ...request(fx), profileId: 'p1' });
      const id = (issued.json() as { id: string }).id;
      await r.post(a, startUrl(id), {});
      r.advance(matchMs(fx));
      const { giveUp: _flag, ...plain } = cut.submission;
      const res = await r.post(a, resultUrl(id), giveUp ? { ...plain, giveUp } : plain);
      expect(res.json(), JSON.stringify(giveUp)).toMatchObject({ status: 'rejected', reason: 'no-finish' });
    }
    expect(await r.store.ledger.entries(a.id)).toEqual([]);
  });
});
