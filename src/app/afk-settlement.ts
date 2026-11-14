import { itemSeasons } from './seasons';
import { customOn, effSets, effTarget, targetScore } from '../config/rules';
import { ruleInputs } from '../game/session';
import { onlineProfileAt } from '../game/online-match';
import { newProfileStats } from '../profile/model';
import { hasAfkReceipt } from '../profile/stats';
import { afkAward, isFullMatch } from '../profile/economy';
import { settleGame } from '../profile/settle';

import type { Session } from '../game/state';
import type { ScoredAfk } from '../game/online-terminal';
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
  /** Match identity whose result was already settled in this session; guards both result paths against a second delivery. */
  let settledMatchIdentity = -1;
  /** True once per match identity (`newGame` and every online start/rematch advance it); false for a repeat. */
  function claim(): boolean {
    if (settledMatchIdentity === S.matchIdentity) return false;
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
  async function record(outcome: ScoredAfk): Promise<boolean> {
    if (S.mode !== 'online' || outcome.kind !== 'scored') return false;
    const side = S.online.side, p = onlineProfileAt(S, side);
    if (!p || pendingAfk?.id === outcome.id) return false;
    const st = S.stats[p.id] || (S.stats[p.id] = newProfileStats());
    if (hasAfkReceipt(st, outcome.id) || !claim()) return false;
    const { evidence } = outcome, rules = ruleInputs(S);
    const turbo = !customOn(rules) && rules.turbo;
    const base = afkAward({
      winner: outcome.winner, side, sets: evidence.sets, setScores: evidence.setScores, score: evidence.score,
      smashes: match.stats.smashes, target: targetScore(turbo), pointsToWin: effTarget(rules), setsToWin: Math.floor(effSets(rules) / 2) + 1,
    });
    const points: [number, number] = [0, 1].map(i => evidence.setScores.reduce((n, s) => n + s[i], 0) + evidence.score[i]) as [number, number];
    const { view, unlocks } = settleGame(st, { kind: 'afk', name: p.name, side, winner: outcome.winner, points, stats: match.stats, playSeconds: match.playSeconds, base, receiptId: outcome.id, full: isFullMatch(effTarget(rules), targetScore(turbo)) }, { hour: deps.hour(), inventory: p.inventory, seasons: itemSeasons() });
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

  return { record, claim, isSettled: (): boolean => settledMatchIdentity === S.matchIdentity };
}
