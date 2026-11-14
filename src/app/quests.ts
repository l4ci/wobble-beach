import type { Profile } from '../config/types';
import type { MatchStats, Side } from '../sim/types';
import { S, repo } from './host';
import { reportSave } from './persistence';
import { createQuestService } from './quest-service';
import { questInventory, questParticipants, questResult } from './quest-context';
/** Subscribers can mount before bootstrap loads profiles. No activation or timer starts at module load. */
export const quests = createQuestService({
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
});
let initialized = false;
const foreground = () => typeof document !== 'undefined' && !document.hidden;
// Persistence failures resolve as an error view and are reported by the service.
// This outer catch observes unexpected orchestration failures without retrying or
// reapplying an award; it does not swallow an unreported failed save.
const run = (task: Promise<void>): void => {
  void task.catch(error => console.warn('Quest update failed', error));
};
export async function initializeQuests(): Promise<void> {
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
    await quests.activate(S.profile.id, true);
  }
}

export function activateQuestProfile(): void {
  if (initialized && foreground() && S.profile) {
    run(quests.activate(S.profile.id, true));
  }
}

export function refreshQuests(intentional = false): void {
  if (!initialized || !foreground()) {
    return;
  }
  if (intentional && S.profile) {
    run(quests.activate(S.profile.id, true));
  } else {
    run(quests.refresh());
  }
}

export function startQuestMatch(profileAt: (side: Side) => Profile | null): void {
  if (initialized) {
    quests.start(questParticipants(S, profileAt));
  }
}

export function settleQuestMatch(winner: Side, stats: MatchStats): void {
  if (initialized) {
    run(quests.settle(questResult(S, winner, stats)));
  }
}

export function abandonQuestMatch(): void {
  if (initialized) {
    quests.abandon();
  }
}
/** Call before removing/replacing stats; later activation must wait until the account write fence returns. */
export function replaceQuestCollection(): void {
  if (initialized) {
    quests.replace();
  }
}
