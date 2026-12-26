import { describe, expect, it, vi } from 'vitest';
import { weekendBonusAt, type VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { bookingsOf, EMPTY_BALANCE, type LedgerBalance } from '../../../packages/server/src/ledger';
import type { StoredTicket } from '../../../packages/server/src/match-store';
import type { ServerEconomy } from '../../../src/app/economy-port';
import { createSettlement, type SettleInput } from '../../../src/app/settlement';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import { ruleInputs } from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { gameResultOf, matchResultOf } from '../../../src/profile/canonical-match';
import { gameAwards, levelFor, levelRewards, type GameAwardView } from '../../../src/profile/economy';
import { newProfileStats } from '../../../src/profile/model';
import { seededRng } from '../../../src/sim/rng';
import type { MatchStats, Side } from '../../../src/sim/types';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { normProfile } from '../../../src/storage/profile-codec';
import { economyPortOf } from './support/economy-port';

// #2900: the card of a profile whose numbers the server owns, next to what the server's own ledger books for the same match.
const SAT = Date.UTC(2026, 11, 26, 12), WED = Date.UTC(2026, 11, 23, 12);
const RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: false } };
const STATS: MatchStats = { longest: 4, rally: 4, smashes: [0, 0], faults: [0, 0], touches: [9, 7] };
const SCORE: [number, number] = [15, 5];

/** One signed-in player (side 0) with `server` as the account's balance and `local` as the numbers this device stored. */
function world(at: number, server: Partial<LedgerBalance> = {}, local: { xp?: number; rewardLevel?: number } = {}) {
  let balance: LedgerBalance = { ...EMPTY_BALANCE, ...server }, view = { gold: balance.gold, xp: balance.xp }, firstWin = false, n = 0, account = 'a', answered = true, revision = 0;
  const S = createAppState({ createFxState, rng: seededRng(1) }).session;
  const p = normProfile({ name: 'Ada', color: 'Blau', country: 'DE' }, () => 'mine')!;
  S.profile = p; S.profiles = [p]; S.stats[p.id] = { ...newProfileStats(), ...local };
  S.mode = 'online'; S.setsMode = 1; S.online.rules = RULES; S.weekendFactor = weekendBonusAt(at).factor;
  S.match.score = [...SCORE]; S.match.sets = [1, 0]; S.match.setScores = [[...SCORE]]; S.match.stats = STATS; S.match.playSeconds = 61;
  const svc = { mode: () => (answered ? 'live' : 'offline'), signedIn: () => true, account: () => account, view: () => (answered ? { ...view, owned: [], revision } : null), quests: () => undefined, visit: async () => undefined } as unknown as ServerEconomy;
  const economy = economyPortOf({ S, persistence: { saveProfile: vi.fn(), saveStatsOf: vi.fn() }, server: svc });
  const settlement = createSettlement({ session: S, repo: new MemoryRepository(() => 'profile'), hour: () => 12, reportSave: vi.fn(), saveProfile: vi.fn(), announceUnlocks: vi.fn(), refreshProfileButton: vi.fn(), economy });
  const settle = (input: SettleInput) => settlement.settle([{ p, side: 0, input }]);
  return {
    S, p, economy, st: S.stats[p.id]!,
    /** The client settles a won match. */
    card() {
      const finished = { winner: 0 as Side, state: S.match, stats: STATS }, played = { mode: S.mode, rules: ruleInputs(S), botLevel: 1 };
      return settle({ kind: 'game', result: matchResultOf(finished, played), base: gameAwards(gameResultOf(finished, played), [true, true])[0]!, full: true });
    },
    departure: () => settle({ kind: 'departure', winner: 0, end: { sets: [0, 0], score: [14, 3], setScores: [], smashes: [0, 0] }, rules: ruleInputs(S), stats: STATS, playSeconds: 61, receiptId: '77:left' }),
    /** The server books the same match; the client reads the new balance. Returns the gold and XP of its rows. */
    book() {
      const id = `t${++n}`;
      const ticket = { id, accountId: 'a', profileId: p.id, opponentAccountId: 'b', opponentProfileId: 'q', version: CANONICAL_VERSION, issuedAt: at, expiresAt: at + 1_000_000, initialFrame: 0, seed: 1, mode: 'online', rules: RULES } as unknown as StoredTicket;
      const result: VerifiedResult = { ticketId: id, version: CANONICAL_VERSION, mode: 'online', winner: 0, score: [...SCORE], sets: [1, 0], setScores: [[...SCORE]], smashes: [0, 0], ticks: 3660, playSeconds: 61, checksum: 1 };
      const mine = bookingsOf(ticket, result, account => (account === 'a' ? balance : null), at, null, null, false, () => firstWin).find(b => b.accountId === 'a')!;
      balance = mine.balance!; firstWin = true; revision++;
      view = { gold: balance.gold, xp: balance.xp };
      return { gold: mine.entries.reduce((s, e) => s + e.gold, 0), xp: mine.entries.reduce((s, e) => s + e.xp, 0) };
    },
    /** The server's balance moves for another reason and the client reads it. */
    read(xp: number) { view = { ...view, xp }; revision++; },
    /** No economy read has answered yet, or the first one does. */
    answer(on: boolean) { answered = on; },
    signIn(id: string) { account = id; },
  };
}
/** All the gold a card lists: the totals and the lines of their own. */
const listed = (v: GameAwardView) => ({ gold: v.gold + (v.levelGold ?? 0) + (v.firstWinGold ?? 0), xp: v.xp });

describe('2900 the card of a match the server books', () => {
  it.each([['a weekday', WED, 1], ['the weekend', SAT, 2]] as const)('lists what the server books, match after match, on %s', (_day, at, factor) => {
    const w = world(at);
    expect(w.S.weekendFactor).toBe(factor);
    let xp = 0, levelGold = 0;
    for (let match = 1; match <= 6; match++) {
      const view = w.card().views[0]!, booked = w.book();
      expect({ match, ...listed(view) }).toEqual({ match, ...booked });
      expect([view.xpBefore, view.xpAfter]).toEqual([xp, xp + booked.xp]);
      xp = view.xpAfter; levelGold += view.levelGold ?? 0;
    }
    expect(levelFor(xp)).toBeGreaterThan(1);
    expect(levelGold).toBe(levelRewards(1, levelFor(xp)).gold);   // each level once
  });

  it('starts from the server XP, not from numbers this device stored', () => {
    const ahead = world(WED, {}, { xp: 5000, rewardLevel: levelFor(5000) });   // a guest's own levels, not on the server
    const behind = world(WED, { xp: 5000, rewardLevel: levelFor(5000) });      // a device that never saw these levels
    for (const w of [ahead, behind]) for (let i = 0; i < 4; i++) expect(listed(w.card().views[0]!)).toEqual(w.book());
  });

  it('keeps the level gold on the card when the booking arrives before the card shows', async () => {
    const w = world(SAT, { xp: 99 });
    const booked = w.departure(), gold = levelRewards(1, 2).gold;
    w.read(booked.views[0]!.xpAfter);
    expect(await booked.saved).toBe(true);
    booked.publish();
    expect(w.S.lastAwards[0]).toMatchObject({ xpBefore: 99, levelGold: gold });
  });

  it('leaves the gold, the XP and the paid level this device stored as they were', () => {
    const w = world(SAT, { xp: 99 }, { xp: 7, rewardLevel: 1 });
    expect(w.card().views[0]!.levelGold).toBe(levelRewards(1, 2).gold);
    expect(w.st).toMatchObject({ gold: 0, xp: 7, rewardLevel: 1, games: 1 });
  });

  describe('two matches without a new economy read between them', () => {
    const gold = levelRewards(1, 2).gold;
    /** The level gold of the next two cards, and the lifetime gold the second one added next to its totals. */
    const twoCards = (w: ReturnType<typeof world>, between = () => {}) => {
      const first = w.card().views[0]!; between();
      const earned = w.st.goldEarned!, second = w.card().views[0]!;
      return { levelGold: [first.levelGold ?? 0, second.levelGold ?? 0], extra: w.st.goldEarned! - earned - second.gold - (second.firstWinGold ?? 0) };
    };

    it('lists a level once while the server view is old', () => {
      expect(twoCards(world(SAT, { xp: 90 }))).toEqual({ levelGold: [gold, 0], extra: 0 });
    });

    it('lists a level once while no read has answered', () => {
      const w = world(SAT, {}, { xp: 90 });
      w.answer(false);
      expect(twoCards(w)).toEqual({ levelGold: [gold, 0], extra: 0 });
    });

    it('lists a level once when a read answers without the match', () => {
      const bought = world(SAT, { xp: 90 }), first = world(SAT, { xp: 90 }, { xp: 90 });
      first.answer(false);
      expect(twoCards(bought, () => bought.read(90)).levelGold).toEqual([gold, 0]);   // a purchase: new revision, same XP
      expect(twoCards(first, () => first.answer(true)).levelGold).toEqual([gold, 0]);
    });

    it('lists the level again for another account', () => {
      const w = world(SAT, { xp: 90 });
      expect(twoCards(w, () => w.signIn('b')).levelGold).toEqual([gold, gold]);
    });
  });

  it('gives the device its own numbers back when a settlement throws', () => {
    const w = world(SAT, { xp: 5000 }, { xp: 7, rewardLevel: 1 }), items = [...w.p.inventory];
    expect(() => w.economy.settle(w.p, w.st, () => { w.st.gold += 9; w.p.inventory.push('x'); throw new Error('broken'); })).toThrow('broken');
    expect(w.st).toMatchObject({ gold: 0, xp: 7, rewardLevel: 1 });
    expect(w.p.inventory).toEqual(items);
  });
});
