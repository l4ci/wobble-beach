import type { Profile } from '../config/types';
import type { QuestState } from '../config/quests';
import type { MatchStats, Side } from '../sim/types';
import { matchLiveness } from '../game/match-liveness';
import { loadLateTexts } from '../i18n';
import type { Session } from '../game/state';
import type { ScoredDeparture } from '../game/online-terminal';
import type { SaveRepository, SaveResult } from '../storage/repository';
import { questDepartureResult } from '../profile/settle';
import { createQuestService } from './quest-service';
import { questGiveUpResult, questInventory, questParticipants, questResult } from './quest-context';

export interface QuestsDeps {
  S: Session;
  repo: Pick<SaveRepository, 'saveStats'>;
  reportSave(r: Promise<SaveResult>): void;
  /**
   * An intentional activation of the active profile at start or on return to the foreground (#1549): the server's W01 visit and
   * economy read follow it. A profile switch tells the economy itself (`setActiveProfile`).
   */
  visited?(profileId: string): void;
  /** The quests the player sees while the server owns the economy (#1549); see `QuestServiceDeps.server`. */
  server?(profileId: string): QuestState | null | undefined;
}

export type Quests = ReturnType<typeof createQuests>;

/** Subscribers can mount before bootstrap loads profiles. No activation or timer starts at construction. */
export function createQuests({ S, repo, reportSave, visited, server }: QuestsDeps) {
  const foreground = () => typeof document !== 'undefined' && !document.hidden;
  const quests = createQuestService({
    getStats: id => S.profiles.some(p => p.id === id) ? S.stats[id] : undefined,
    inventory: id => questInventory(S.profiles.find(p => p.id === id) ?? null),
    activeProfileId: () => S.profile?.id ?? null,
    now: () => Date.now(),
    zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    saveStats: async (id, stats) => {
      try {
        return await repo.saveStats(id, stats);
      } catch {
        return { ok: false, reason: 'local' };
      }
    },
    schedule: (ms, run) => {
      const timer = setTimeout(() => {
        if (foreground()) {
          run();
        }
      }, ms);
      return () => clearTimeout(timer);
    },
    reportSave,
    server,
    periodChanged: id => visited?.(id),
  });
  let initialized = false;
  // Persistence failures resolve as an error view and are reported by the service.
  // This outer catch observes unexpected orchestration failures without retrying or
  // reapplying an award; it does not swallow an unreported failed save.
  const run = (task: Promise<void>): void => {
    void task.catch(error => console.warn('Quest update failed', error));
  };
  /**
   * A match is live while it runs or is paused; the menu, the bracket, a finished game and a pause over its result are not.
   * The quest match has settled or been abandoned at `over` already, so abandoning again over the result is a no-op.
   */
  const matchLive = (): boolean => matchLiveness(S).live;
  /** Called every frame and before each refresh: the quest module itself decides when a match counts as abandoned. */
  function observeQuestMatch(): void {
    if (initialized && !matchLive()) {
      quests.abandon();
    }
  }
  function refreshQuests(intentional = false): void {
    observeQuestMatch();
    if (!initialized || !foreground()) {
      return;
    }
    if (intentional && S.profile) {
      run(quests.activate(S.profile.id, true));
      visited?.(S.profile.id);
    } else {
      run(quests.refresh());
    }
  }
  return {
    /** The service for the quest screens (`view`, `subscribe`, `retry`); other callers use the narrow functions below. */
    quests,
    /** Pays one finished quest (the claim button, the economy's claim port, the debug hook). */
    claimQuest: quests.claim,
    /** The server's quest state changed (an economy read): repaint and announce quests that turned claimable. */
    questsServerChanged: quests.serverChanged,
    /** Debug hook only: activates a profile's quests whatever the foreground state. */
    activateQuest: quests.activate,
    /** Debug hook only: replaces the quest collection without the `initialized` guard of `replaceQuestCollection`. */
    replaceQuests: quests.replace,
    async initializeQuests(): Promise<void> {
      if (initialized) {
        return;
      }
      initialized = true;
      document.addEventListener('visibilitychange', () => {
        if (foreground()) {
          refreshQuests(true);
        }
      });
      if (S.profile && foreground()) {
        visited?.(S.profile.id);
        await quests.activate(S.profile.id, true);
        // A wear quest names an item on the first screen, and item names are late texts (#2947): the boot waits for texts asked for here.
        const shown = quests.view(S.profile.id)?.state;
        if (shown && [...shown.daily.quests, ...shown.weekly.quests].some(q => q.params.item)) void loadLateTexts().catch(() => undefined);
      }
    },
    activateQuestProfile(): void {
      if (initialized && foreground() && S.profile) {
        run(quests.activate(S.profile.id, true));
      }
    },
    refreshQuests,
    startQuestMatch(profileAt: (side: Side) => Profile | null): void {
      if (initialized) {
        quests.start(questParticipants(S, profileAt));
      }
    },
    settleQuestMatch(winner: Side, stats: MatchStats): void {
      if (initialized) {
        run(quests.settle(questResult(S, winner, stats)));
      }
    },
    settleQuestGiveUp(giver: Side | null, stats: MatchStats): void {
      if (initialized) {
        run(quests.settle(questGiveUpResult(S, giver, stats)));
      }
    },
    settleQuestDeparture(departure: ScoredDeparture, stats: MatchStats): void {
      if (initialized) {
        run(quests.settle(questDepartureResult(departure, stats)));
      }
    },
    observeQuestMatch,
    /** Call before removing/replacing stats; later activation must wait until the account write fence returns. */
    replaceQuestCollection(): void {
      if (initialized) {
        quests.replace();
      }
    },
  };
}
