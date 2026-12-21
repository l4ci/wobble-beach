import { memoryWorld } from '../src/memory-world';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION, idleSides, newProfileStats, resimulate, settleSide, type CanonicalOutcome } from '@wobble/shared/match';
import { ROUTES } from '@wobble/shared/protocol';
import { decodeFrames, type ConformanceFixture } from '../../../tests/fixtures/conformance/conformance';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { bookingsOf, type LedgerBalance } from '../src/ledger';
import type { StoredTicket } from '../src/match-store';
import { TICKETS, authDeps, joinBody, joinUrl, login, matchMs, request, resultUrl, startUrl, submissionOf, type Account } from './match-http';

// AC-4 of #1343: the conformance fixtures (tests/fixtures/conformance), booked by the server, come out with the gold and XP the
// client's settlement (`settleSide`, the recorded `expected.settled`) gives for the same match.
const fixtures = (JSON.parse(readFileSync(new URL('../../../tests/fixtures/conformance/matches.json', import.meta.url), 'utf8')) as { fixtures: ConformanceFixture[] }).fixtures;
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

const outcomeOf = (fx: ConformanceFixture): CanonicalOutcome =>
  resimulate({ seed: fx.seed, ...(fx.initialFrame === undefined ? {} : { initialFrame: fx.initialFrame }), rules: fx.rules, frames: decodeFrames(fx.frames) });
/** The verified result the match route stores for a finished log (`resultOf` in match-submit.ts). */
const verifiedOf = (fx: ConformanceFixture, o: CanonicalOutcome): VerifiedResult => {
  const s = o.state;
  return {
    ticketId: fx.name, mode: fx.rules.mode as VerifiedResult['mode'], version: CANONICAL_VERSION, winner: o.finish!.winner, score: [s.score[0], s.score[1]], sets: [s.sets[0], s.sets[1]],
    setScores: s.setScores.map(p => [p[0], p[1]] as [number, number]), smashes: [s.stats.smashes[0], s.stats.smashes[1]], ticks: o.ticks, playSeconds: s.playSeconds, checksum: o.checksum >>> 0,
  };
};
const balanceOf = (st: ReturnType<typeof newProfileStats>): LedgerBalance =>
  ({ gold: st.gold, xp: st.xp, goldEarned: st.goldEarned ?? 0, rewardStreak: st.rewardStreak ?? 0, rewardLevel: st.rewardLevel ?? 1 });

describe('shadow ledger conformance: each fixture booked from its opening equals the client settlement', () => {
  for (const fx of fixtures.filter(f => f.rules.mode !== 'bots')) {
    it(`${fx.name}: gold, XP, reward streak and level`, () => {
      const o = outcomeOf(fx), result = verifiedOf(fx, o);
      // Both seats on the ticket so both sides are compared, also for a local fixture (the route books seat 0 only there).
      const t = { id: fx.name, issuedAt: 100, version: CANONICAL_VERSION, rules: { ...fx.rules, level: fx.rules.level ?? 1 }, accountId: 'a0', profileId: 'p0', opponentAccountId: 'a1', opponentProfileId: 'p1' } as unknown as StoredTicket;
      const opening = (side: 0 | 1): LedgerBalance | null => {
        const open = fx.opening[side];
        return open ? { ...balanceOf({ ...newProfileStats(), ...open }) } : null;
      };
      const booked = bookingsOf(t, result, a => opening(a === 'a0' ? 0 : 1), 1, idleSides(fx.rules.mode, o.activity));
      for (const side of [0, 1] as const) {
        const expected = fx.expected.settled[side];
        if (!expected) continue;
        const b = booked.find(x => x.accountId === (side === 0 ? 'a0' : 'a1'));
        expect(b?.balance, `${fx.name} side ${side}`).toEqual({ gold: expected.gold, xp: expected.xp, goldEarned: expected.goldEarned, rewardStreak: expected.rewardStreak, rewardLevel: expected.rewardLevel });
        expect(b!.entries.reduce((n, e) => n + e.gold, 0), `${fx.name} side ${side} entries`).toBe(expected.gold - (fx.opening[side]!.gold));
      }
    });
  }
});

describe('1445 a held ticket: one held row per seat with what the seat would have been paid, the balance left as it is', () => {
  for (const fx of fixtures.filter(f => f.rules.mode === 'online')) {
    it(`${fx.name}: held gold and XP equal the booking's sums`, () => {
      const o = outcomeOf(fx), result = verifiedOf(fx, o);
      const t = { id: fx.name, issuedAt: 100, version: CANONICAL_VERSION, rules: { ...fx.rules, level: fx.rules.level ?? 1 }, accountId: 'a0', profileId: 'p0', opponentAccountId: 'a1', opponentProfileId: 'p1' } as unknown as StoredTicket;
      const opening = (a: string): LedgerBalance | null => { const open = fx.opening[a === 'a0' ? 0 : 1]; return open ? balanceOf({ ...newProfileStats(), ...open }) : null; };
      const paid = bookingsOf(t, result, opening, 1), held = bookingsOf(t, result, opening, 1, null, [true, true]);
      expect(held.map(b => b.accountId)).toEqual(paid.map(b => b.accountId));
      for (const [k, b] of held.entries()) {
        const sum = (key: 'gold' | 'xp') => paid[k]!.entries.reduce((n, e) => n + e[key], 0);
        expect(b.entries, `${fx.name} ${b.accountId}`).toEqual([{ ticketId: fx.name, accountId: b.accountId, profileId: b.profileId, source: 'held', gold: sum('gold'), xp: sum('xp'), economyVersion: paid[k]!.entries[0]!.economyVersion, bookedAt: 1 }]);
        expect(b.balance, `${fx.name} ${b.accountId} balance`).toBeNull();
      }
    });
  }
});

describe('1480 one held seat: it books its held row, the other seat books exactly what an unheld ticket pays it', () => {
  for (const fx of fixtures.filter(f => f.rules.mode === 'online')) {
    it(`${fx.name}: per seat`, () => {
      const o = outcomeOf(fx), result = verifiedOf(fx, o);
      const t = { id: fx.name, issuedAt: 100, version: CANONICAL_VERSION, rules: { ...fx.rules, level: fx.rules.level ?? 1 }, accountId: 'a0', profileId: 'p0', opponentAccountId: 'a1', opponentProfileId: 'p1' } as unknown as StoredTicket;
      const opening = (a: string): LedgerBalance | null => { const open = fx.opening[a === 'a0' ? 0 : 1]; return open ? balanceOf({ ...newProfileStats(), ...open }) : null; };
      const paid = bookingsOf(t, result, opening, 1), all = bookingsOf(t, result, opening, 1, null, [true, true]);
      for (const seat of [0, 1] as const) {
        const one = bookingsOf(t, result, opening, 1, null, seat === 0 ? [true, false] : [false, true]);
        const account = seat === 0 ? 'a0' : 'a1', other = seat === 0 ? 'a1' : 'a0';
        expect(one.find(b => b.accountId === account), `${fx.name} held ${account}`).toEqual(all.find(b => b.accountId === account));
        expect(one.find(b => b.accountId === other), `${fx.name} paid ${other}`).toEqual(paid.find(b => b.accountId === other));
      }
    });
  }
});

describe('shadow ledger conformance through the match route', () => {
  async function setup() {
    let now = 10_000_000, seed = 1;
    const { store, auth: authStore } = memoryWorld(() => now);
    const auth = authDeps(authStore, () => now);
    const app = await testApp({ store, ...auth.deps, matches: { enabled: true, newSeed: () => seed, sweepMs: 0, limits: { issueJoinPerMinute: 1000, issueJoinPerHour: 10_000, submitPerMinute: 1000, submitPerHour: 10_000 } } } as AppDeps);
    const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
    const account = async (name: string, profileId: string) => {
      const a = await login(app, store, auth.token, name);
      const id = ((await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json() as { accountId: string }).accountId;
      const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
      const doc = { key: `profile:${profileId}`, body: { id: profileId, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now };
      await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
        payload: JSON.stringify({ local: [doc], accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
      return { ...a, id };
    };
    /** Plays `fx` on a ticket of `a` (and joined by `b` for online); null when the route refuses the fixture's rules. */
    const play = async (fx: ConformanceFixture, a: Account, pa: string, b?: Account, pb?: string): Promise<boolean> => {
      seed = fx.seed;
      const issued = await post(a, TICKETS, { ...request(fx), profileId: pa });
      if (issued.statusCode !== 201) return false;
      const id = (issued.json() as { id: string }).id;
      if (fx.rules.mode === 'online') {
        expect((await post(b!, joinUrl(id), joinBody({ profileId: pb }))).statusCode).toBe(200);
        now += 300_000;
        expect((await post(a, resultUrl(id), submissionOf(fx))).statusCode).toBe(202);
        expect((await post(b!, resultUrl(id), submissionOf(fx))).statusCode).toBe(200);
      } else {
        expect((await post(a, startUrl(id), {})).statusCode).toBe(200);   // a local log counts from its start mark (#2706)
        now += matchMs(fx);   // a local log is bounded by the wall time since its ticket (#1497)
        expect((await post(a, resultUrl(id), submissionOf(fx))).statusCode).toBe(200);
      }
      return true;
    };
    return { store, account, play, post, close: () => app.close() };
  }

  // One test per fixture on one shared server (#2180): booking every fixture in a single test ran near vitest's 5 s default.
  describe('a fresh profile per fixture: the booked balance equals settleSide on a fresh client profile, both seats online', () => {
    const routed = fixtures.filter(f => f.rules.mode !== 'bots');
    let r: Awaited<ReturnType<typeof setup>>;
    beforeAll(async () => { r = await setup(); });
    afterAll(async () => { await r.close(); });

    it.each(routed.map((fx, i) => [fx.name, fx, i] as const))('%s', async (_name, fx, i) => {
      const a = await r.account(`fresh-a${i}`, 'pa'), b = await r.account(`fresh-b${i}`, 'pb');
      if (!(await r.play(fx, a, 'pa', b, 'pb'))) return;
      const o = outcomeOf(fx);
      for (const [side, acc, p] of [[0, a, 'pa'], [1, b, 'pb']] as const) {
        if (side === 1 && fx.rules.mode !== 'online') continue;
        const st = newProfileStats();
        settleSide(st, o, side, { hour: 12, inventory: [] });
        expect(await r.store.ledger.balance(acc.id, p), `${fx.name} side ${side}`).toEqual(balanceOf(st));
      }
    });

    // A fixture whose rules the route refuses is not booked above; this keeps at least five of them booked (a ticket issued is
    // a fixture played: past the ticket, `play` asserts every step). Its own server: the shared one has used up its login-mail cap for new addresses (`allowMail`).
    it('the route issues a ticket for at least five of the fixtures', async () => {
      const s = await setup();
      closers.push(s.close);
      let issued = 0;
      for (const [i, fx] of routed.entries()) {
        const a = await s.account(`issue-a${i}`, 'pa');
        if ((await s.post(a, TICKETS, { ...request(fx), profileId: 'pa' })).statusCode === 201) issued++;
      }
      expect(issued).toBeGreaterThanOrEqual(5);
    });
  });

  // Plays all 15 bot fixtures on one profile, so it cannot be split per fixture (#2188). Measured worst 11.5 s under `pnpm test`
  // load, 10.3-11.0 s alone (base 72e97c2ff); the 5 s default failed it. 30 s is about 2.6x that worst case.
  it('one profile playing every bot fixture in order: streaks and level gold accumulate as on the client', async () => {
    const r = await setup(), a = await r.account('serial', 'p1'), st = newProfileStats();
    closers.push(r.close);
    for (const fx of fixtures.filter(f => f.rules.mode === 'bot')) {
      expect(await r.play(fx, a, 'p1')).toBe(true);
      settleSide(st, outcomeOf(fx), 0, { hour: 12, inventory: [] });
      expect(await r.store.ledger.balance(a.id, 'p1'), fx.name).toEqual(balanceOf(st));
    }
    expect(st.rewardLevel ?? 1).toBeGreaterThan(1);
  }, 30_000);
});
