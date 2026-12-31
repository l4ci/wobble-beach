import { ruleInputs } from '../game/session';
import { trialMatch } from '../game/playtest';
import { offRecord } from '../game/match-counts';
import { isLive, onlineProfileAt, onlineView, quitDeparture } from '../game/online-match';
import { newProfileStats } from '../profile/model';
import { hasAfkReceipt } from '../profile/stats';
import { countedOnlineResult } from '../config/online-result';

import type { Session } from '../game/state';
import type { OnlineEvent, ScoredDeparture } from '../game/online-terminal';
import type { MatchStats, Side } from '../sim/types';
import type { SeatResult, SettlementService } from './settlement';
import type { SaveRepository, SaveResult } from '../storage/repository';

/** How a match ended, for the settlement: an online end event of the game, a played finish (local or online), or a local give-up (#2410; `giver` null: two players on one device, nobody wins). */
export type MatchEnd = OnlineEvent | { kind: 'played'; winner: Side; stats: MatchStats; unpaid?: boolean } | { kind: 'giveup'; giver: Side | null; stats: MatchStats; unpaid?: boolean };

/**
 * `settled`: written and shown. `retrying`: counted and in memory, the stats write is retried until it lands or about
 * 10 minutes pass (an AFK or departure end shows once it lands). `duplicate`: this match, or this outcome id, was already settled. `not-counted`: nothing to settle.
 */
export type SettleOutcome = 'settled' | 'retrying' | 'duplicate' | 'not-counted';

export interface MatchSettlementDeps {
  session: Session;
  repo: Pick<SaveRepository, 'saveStats'>;
  schedule: (ms: number, run: () => void) => () => void;
  /** Milliseconds of a monotonic clock: the retry limit counts from a result's first try. */
  now: () => number;
  /** Tells the player that a result was not saved (#2511); called once per stop, never over a newer match. */
  announceUnsaved: () => void;
  reportSave: (saved: Promise<SaveResult>) => void;
  /** The one write protocol of every result kind (#2108): guard, stats and profile write, end card and toasts. */
  settlement: Pick<SettlementService, 'settle'>;
  /** The seats a played finish settles (the profiles at both sides and their awards). */
  playedSeats(winner: Side, stats: MatchStats): readonly SeatResult[];
  /** The seats a local give-up settles: every profile's partial reward for what was played (`giveUpBase`), the tournament's staying player included. */
  givenUpSeats(giver: Side | null, stats: MatchStats): readonly SeatResult[];
  /** Runs once a paid give-up was settled: the quest credit for the points, sets, touches and smashes played. */
  afterGivenUp(giver: Side | null, stats: MatchStats): void;
  /** Runs once a counted online departure was settled (the leaving seat and the staying one): the quest credit the server gives it (#2694). */
  afterDeparture(departure: ScoredDeparture, stats: MatchStats): void;
  /** Runs once a paid played finish was settled: the quest credit. An unpaid one gets none (#2443); its quest match is abandoned when the match ends. */
  afterPlayed(winner: Side, stats: MatchStats): void;
  /** Whether the rules in play make a full match (the forfeit's `full`). */
  forfeitFull(): boolean;
}

export type MatchSettlement = ReturnType<typeof createMatchSettlement>;

const RETRY_MIN_MS = 2000, RETRY_MAX_MS = 30_000, RETRY_LIMIT_MS = 10 * 60_000;

/**
 * Settles every match end exactly once. The key is the session's `matchIdentity` (advanced by `newGame` and every online
 * start or rematch): the first end of an identity claims it, any later one is a duplicate, whatever its kind. An AFK or
 * departure end also carries an outcome id whose receipt goes into the stats document with the credit, so a reload does not
 * count it again. A stats write that fails stays in memory and is retried until it lands; after about 10 minutes the retry
 * stops and the player learns that the result was not saved.
 */
export function createMatchSettlement(deps: MatchSettlementDeps) {
  const S = deps.session, match = S.match, repo = deps.repo;

  // ---------- Streak hold ----------
  // Persist the reset while the page is alive; only this page can restore its previous streak.
  // A reload intentionally has no hold to restore and therefore keeps the persisted reset.
  let streakHold: { identity: number; profileId: string; count: number | undefined; retry: (() => void) | null } | null = null;
  function restoreStreak(): string | null {
    const hold = streakHold;
    if (!hold || hold.identity !== S.matchIdentity) return null;
    hold.retry?.(); streakHold = null;
    const st = S.stats[hold.profileId];
    if (!st) return null;
    if (hold.count === undefined) delete st.rewardStreak; else st.rewardStreak = hold.count;
    return hold.profileId;
  }
  async function persistReset(): Promise<boolean> {
    const hold = streakHold;
    if (!hold || hold.identity !== S.matchIdentity) return false;
    const saved = repo.saveStats(hold.profileId, S.stats[hold.profileId]);
    deps.reportSave(saved);
    if ((await saved).ok) return true;
    if (streakHold === hold) hold.retry = deps.schedule(RETRY_MIN_MS, () => { hold.retry = null; void persistReset(); });
    return false;
  }
  /** Called around online ticks: only confirmed scores arm the reset; uncounted terminals undo it. */
  async function observe(): Promise<boolean> {
    if (S.mode !== 'online') return false;
    const o = onlineView(S);
    if (offRecord(S)) return false;   // no match for the streak: a playtest (#2982), two against two (#3000)
    if (!o.conn.policy.pays) return false;   // it changes no streak, so there is nothing to hold
    if (o.phase === 'ended') {
      const courtWinner = match.phase === 'over' ? (match.sets[1] > match.sets[0] ? 1 : 0) : null;
      const result = countedOnlineResult(o, courtWinner);
      const id = result.kind === 'uncounted' ? restoreStreak() : null;
      if (!id) return false;
      const saved = repo.saveStats(id, S.stats[id]); deps.reportSave(saved);
      return (await saved).ok;
    }
    if (!isLive(o.phase) || settledMatchIdentity === S.matchIdentity || streakHold?.identity === S.matchIdentity) return false;
    if (!match.score.some(n => n > 0) && !match.sets.some(n => n > 0) && !match.setScores.some(p => p.some(n => n > 0))) return false;
    const p = onlineProfileAt(S, o.side);
    if (!p) return false;
    const st = S.stats[p.id] || (S.stats[p.id] = newProfileStats());
    streakHold?.retry?.();
    streakHold = { identity: S.matchIdentity, profileId: p.id, count: st.rewardStreak, retry: null };
    if (st.rewardStreak !== undefined) st.rewardStreak = 0;
    return persistReset();
  }

  // ---------- Claim ----------
  /** Match identity whose result was already settled in this session. */
  let settledMatchIdentity = -1;
  /** True once per match identity; false for a repeat. A claim ends the streak hold: the result owns the streak now. */
  function claim(): boolean {
    if (settledMatchIdentity === S.matchIdentity) return false;
    restoreStreak();
    settledMatchIdentity = S.matchIdentity; return true;
  }

  /** The seats an end settles, after its claim; or why it settles nothing. Never awaits: the claim and the settle stay in one step. */
  function admit(e: MatchEnd): readonly SeatResult[] | 'duplicate' | 'not-counted' {
    if (trialMatch(S)) return 'not-counted';   // numbers nobody saved (#3065): no gold, no XP, nothing written
    if (e.kind === 'played') return claim() ? deps.playedSeats(e.winner, e.stats) : 'duplicate';
    if (e.kind === 'giveup') return claim() ? deps.givenUpSeats(e.giver, e.stats) : 'duplicate';
    if (S.mode !== 'online') return 'not-counted';
    const side = onlineView(S).side as Side, p = onlineProfileAt(S, side);
    if (!p) return 'not-counted';
    if (e.kind === 'forfeit') {
      if (e.winner !== 0 && e.winner !== 1) return 'not-counted';
      return claim() ? [{ p, side, input: { kind: 'forfeit', winner: e.winner, full: deps.forfeitFull() } }] : 'duplicate';
    }
    // AFK and departure: the receipt in the stats document refuses a redelivery, also after a reload.
    const o = e.outcome, st = S.stats[p.id] || (S.stats[p.id] = newProfileStats());
    if (hasAfkReceipt(st, o.id) || !claim()) return 'duplicate';
    const end = { ...o.evidence, smashes: match.stats.smashes };
    return [{ p, side, input: { kind: e.kind, winner: o.winner, end, rules: ruleInputs(S), stats: match.stats, playSeconds: match.playSeconds, receiptId: o.id } }];
  }

  // ---------- Write and retry ----------
  /**
   * A settled result whose stats write failed: its documents stay in memory with the credit (and receipt). `identity` is the
   * match it settled; `publish` (AFK and departure only) shows it once written, the end cards only while that match is current.
   * `since`: the clock at its first try, where the retry limit starts.
   */
  interface Pending { ids: readonly string[]; identity: number; publish: ((cards: boolean) => void) | null; since: number }
  let pending: Pending[] = [], retryTimer: (() => void) | null = null, retryMs = RETRY_MIN_MS;
  function armRetry(): void {
    if (retryTimer || !pending.length) return;
    retryTimer = deps.schedule(retryMs, () => { retryTimer = null; void retryPending(); });
    retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
  }

  // ---------- Unsaved notice ----------
  /** Match identities of stopped results whose notice waits: it shows over their own match or the menu, never over a newer match. */
  let unsaved: number[] = [], noticeTimer: (() => void) | null = null;
  function announceStopped(): void {
    const shown = unsaved.filter(identity => identity === S.matchIdentity || match.phase === 'menu');
    if (shown.length) { unsaved = unsaved.filter(identity => !shown.includes(identity)); deps.announceUnsaved(); }
    if (unsaved.length && !noticeTimer) noticeTimer = deps.schedule(RETRY_MIN_MS, () => { noticeTimer = null; announceStopped(); });
  }
  /**
   * Writes each pending document once more, once per tick however many ends wait on it (the same object, never a second
   * credit); then publishes every end whose documents all landed. The failure was reported with the end's first write, so a
   * retry reports nothing: one save-failed toast per match end, not one per retry. An end pending for the retry limit stops
   * without another write; its documents keep the credit in memory, and the player hears once that the result was not saved.
   */
  async function retryPending(): Promise<void> {
    const at = deps.now(), live = pending.map(p => ({ ...p, ids: p.ids.filter(id => S.stats[id]) }))   // a removed document has nothing left to write
      .filter(p => p.ids.length);
    pending = [];
    const batch = live.filter(p => at - p.since < RETRY_LIMIT_MS), stopped = live.filter(p => !batch.includes(p));
    if (stopped.length) { unsaved.push(...new Set(stopped.map(p => p.identity))); announceStopped(); }
    const ids = [...new Set(batch.flatMap(p => p.ids))];
    const written = new Map(await Promise.all(ids.map(async id => [id, (await repo.saveStats(id, S.stats[id]!)).ok] as const)));
    for (const pend of batch) {
      if (pend.ids.every(id => written.get(id))) pend.publish?.(pend.identity === S.matchIdentity); else pending.push(pend);
    }
    if (pending.length) armRetry(); else retryMs = RETRY_MIN_MS;
  }

  /** Settles one match end: claim, settle, write; a played or forfeit end shows at once, an AFK or departure end once written. */
  async function end(e: MatchEnd): Promise<SettleOutcome> {
    const seats = admit(e);
    if (typeof seats === 'string') return seats;
    const local = e.kind === 'played' || e.kind === 'giveup', unpaid = S.mode === 'online' ? !onlineView(S).conn.policy.pays : local && !!e.unpaid;
    const identity = S.matchIdentity, since = deps.now(), booked = deps.settlement.settle(S.mode === 'online' && unpaid ? [] : seats, unpaid);
    const early = e.kind === 'afk' || e.kind === 'departure';
    if (!early) booked.publish();
    if (e.kind === 'played' && !unpaid) deps.afterPlayed(e.winner, e.stats);
    if (e.kind === 'giveup' && !unpaid) deps.afterGivenUp(e.giver, e.stats);
    if (e.kind === 'departure' && !unpaid) deps.afterDeparture(e.outcome, match.stats);
    const publish = early ? (cards: boolean) => booked.publish({ cards }) : null;
    if (await booked.saved) { publish?.(identity === S.matchIdentity); return 'settled'; }
    pending.push({ ids: seats.map(s => s.p.id), identity, publish, since });
    armRetry();
    return 'retrying';
  }

  /** This side quits: a live match that already counts is its loss, settled before the leave clears the match. */
  function leaving(): Promise<SettleOutcome> {
    void observe();
    const departure = S.mode === 'online' ? quitDeparture(S) : null;
    return departure ? end({ kind: 'departure', outcome: departure }) : Promise.resolve('not-counted');
  }

  /** The win streak the running match holds back; null while it holds none. A page that takes the match up again needs it (#2964). */
  const heldStreak = (): number | null => (streakHold?.identity === S.matchIdentity ? streakHold.count ?? null : null);

  return { end, leaving, observe, heldStreak, settled: (): boolean => settledMatchIdentity === S.matchIdentity };
}
