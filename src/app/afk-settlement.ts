import { itemSeasons } from './seasons';
import { customOn, effSets, effTarget, targetScore } from '../config/rules';
import { ruleInputs } from '../game/session';
import { onlineProfileAt, isLive } from '../game/online-match';
import { newProfileStats } from '../profile/model';
import { hasAfkReceipt } from '../profile/stats';
import { afkAward, awardFor, fullMatchOf } from '../profile/economy';
import { settleGame } from '../profile/settle';

import type { Session } from '../game/state';
import type { ScoredAfk, ScoredDeparture } from '../game/online-terminal';
import type { AchievementUnlock } from '../profile/achievements';
import type { SaveRepository, SaveResult } from '../storage/repository';

export interface AfkSettlementDeps {
  session: Session;
  repo: Pick<SaveRepository, 'saveStats'>;
  hour: () => number;
  schedule: (ms: number, run: () => void) => () => void;
  reportSave: (saved: Promise<SaveResult>) => void;
  saveProfile: () => void;
  announceUnlocks: (profileId: string, unlocks: readonly AchievementUnlock[]) => void;
  refreshProfileButton: () => void;
}

/** Owns the AFK write/retry and the match claim shared with the other result paths. */
export function createAfkSettlement(deps: AfkSettlementDeps) {
  const S = deps.session, match = S.match, repo = deps.repo;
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
    if (streakHold === hold) hold.retry = deps.schedule(2000, () => { hold.retry = null; void persistReset(); });
    return false;
  }
  /** Called around online ticks: only confirmed scores arm the reset; uncounted terminals undo it. */
  async function track(): Promise<boolean> {
    if (S.mode !== 'online') return false;
    const o = S.online;
    if (o.phase === 'ended') {
      const uncounted = o.endReason === 'desync' || o.endReason === 'scoreless' || o.endReason === 'simultaneous' || o.endReason === 'abandoned'
        || (o.endReason === 'afk' && o.afkEnd?.kind === 'unscored')
        || ((o.endReason === 'left' || o.endReason === 'disconnected') && !o.departureEnd);
      const id = uncounted ? restoreStreak() : null;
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
  /** Match identity whose result was already settled in this session; guards both result paths against a second delivery. */
  let settledMatchIdentity = -1;
  /** True once per match identity (`newGame` and every online start/rematch advance it); false for a repeat. */
  function claim(): boolean {
    if (settledMatchIdentity === S.matchIdentity) return false;
    restoreStreak();
    settledMatchIdentity = S.matchIdentity; return true;
  }

  /** A scored AFK end whose single stats write failed: the document stays in memory with its credit and receipt. */
  interface PendingAfk { id: string; profileId: string; publish: () => void; tries: number; timer: (() => void) | null }
  let pendingAfk: PendingAfk | null = null;
  const AFK_RETRY_MS = 2000, AFK_RETRY_MAX = 5;

  /** Writes the pending AFK document once more (the same object, never a second credit); true once it is saved. */
  async function retryPendingAfk(): Promise<boolean> {
    const pend = pendingAfk, st = pend && S.stats[pend.profileId];
    if (!pend || !st) { pendingAfk = null; return false; }
    if (pend.timer) { pend.timer(); pend.timer = null; }
    const saved = repo.saveStats(pend.profileId, st);
    deps.reportSave(saved);
    if (!(await saved).ok) { scheduleAfkRetry(pend); return false; }
    pendingAfk = null; pend.publish(); return true;
  }
  function scheduleAfkRetry(pend: PendingAfk): void {
    if (pend.tries++ >= AFK_RETRY_MAX) return;   // still in memory: any later save of this document carries it
    pend.timer = deps.schedule(AFK_RETRY_MS, () => { void retryPendingAfk(); });
  }

  /**
   * Credits this device's profile for a peer-agreed scored AFK end, exactly once: the statistics, the reward and the receipt
   * of the outcome id go into the stats document together, in one write. A redelivery (receipt present, also after a reload)
   * or a second match result changes nothing. The opponent's profile is theirs to record.
   * Unscored ends never reach here. Awards and toasts appear only once the write succeeded.
   */
  async function record(outcome: ScoredAfk | ScoredDeparture): Promise<boolean> {
    if (S.mode !== 'online' || (outcome.kind !== 'scored' && outcome.kind !== 'departure')) return false;
    const side = S.online.side, p = onlineProfileAt(S, side);
    if (!p || pendingAfk?.id === outcome.id) return false;
    const st = S.stats[p.id] || (S.stats[p.id] = newProfileStats());
    if (hasAfkReceipt(st, outcome.id) || !claim()) return false;
    const { evidence } = outcome, rules = ruleInputs(S);
    const turbo = !customOn(rules) && rules.turbo;
    // During a set break (and the final checksum wait), score is already the last entry in setScores.
    const openScore = outcome.kind === 'departure' && (match.phase === 'setend' || match.phase === 'over') ? [0, 0] as const : evidence.score;
    const base = outcome.kind === 'departure'
      ? outcome.winner === side ? awardFor({ winner: outcome.winner, side, sets: [...evidence.sets], setScores: [...evidence.setScores, openScore], smashes: match.stats.smashes, target: targetScore(turbo), pointsToWin: effTarget(rules), mode: 'online', botLevel: 0 }) : { gold: 0, xp: 0 }
      : afkAward({
      winner: outcome.winner, side, sets: evidence.sets, setScores: evidence.setScores, score: evidence.score,
      smashes: match.stats.smashes, target: targetScore(turbo), pointsToWin: effTarget(rules), setsToWin: Math.floor(effSets(rules) / 2) + 1,
    });
    const points: [number, number] = [0, 1].map(i => evidence.setScores.reduce((n, s) => n + s[i], 0) + openScore[i]) as [number, number];
    const { view, unlocks } = settleGame(st, { kind: outcome.kind === 'departure' ? 'departure' : 'afk', name: p.name, side, winner: outcome.winner, points, stats: match.stats, playSeconds: match.playSeconds, base, receiptId: outcome.id, full: fullMatchOf(rules) }, { hour: deps.hour(), inventory: p.inventory, seasons: itemSeasons() });
    const publish = (): void => {
      S.lastAwards = side === 0 ? [view, null] : [null, view];
      deps.announceUnlocks(p.id, unlocks);
      if (p === S.profile) deps.refreshProfileButton();
    };
    const saved = repo.saveStats(p.id, st);
    deps.reportSave(saved);
    if (view?.levelItems) deps.saveProfile();
    if ((await saved).ok) { publish(); return true; }
    const pend: PendingAfk = { id: outcome.id, profileId: p.id, publish, tries: 0, timer: null };
    pendingAfk = pend; scheduleAfkRetry(pend);
    return false;
  }

  return { track, record, claim, isSettled: (): boolean => settledMatchIdentity === S.matchIdentity };
}
