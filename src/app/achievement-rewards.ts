import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import type { AchievementRewardsUi } from '../ui/context';

/** The server side of the reward tiers: who is signed in, whose economy is the server's, and the read itself. */
export interface AchievementRewardSource {
  /** The signed-in account; a change drops the cached tiers. */
  scope(): string | null;
  /** The economy mode of the profile; only `local` has no server tiers. */
  mode(profileId: string): 'local' | 'live' | 'offline';
  /** The server's tiers, null when unknown. May reject (transport). */
  read(profileId: string): Promise<AchievementRewardTiers | null>;
}

/**
 * The one owner of the server's achievement reward tiers (#1950) for the main menu badge and the achievements rows.
 * It keeps the reply of one scope (account, profile, server rewards on), drops a reply that arrives after the scope
 * or a reset moved on, allows one read at a time and tells its listeners when a reply lands. A rejected read leaves
 * no reply, so the next `load` reads again.
 */
export function createAchievementRewards(source: AchievementRewardSource): AchievementRewardsUi {
  const listeners = new Set<() => void>();
  let scope = '', reply: AchievementRewardTiers | null | undefined, reading = false, seq = 0;
  const live = (profileId: string): boolean => source.mode(profileId) !== 'local';
  const scopeOf = (profileId: string): string => `${source.scope() ?? ''}/${profileId}/${live(profileId)}`;
  /** A new scope or a reset forgets the reply and orphans the read in flight. */
  function forget(next: string): void {
    scope = next; reply = undefined; reading = false; seq++;
  }
  return {
    tiers(profileId) {
      if (!live(profileId)) return undefined;
      return scopeOf(profileId) === scope ? reply ?? null : null;
    },
    load(profileId, when = 'missing') {
      const now = scopeOf(profileId);
      if (now !== scope || when === 'reset') forget(now);
      if (!live(profileId) || reading || (when === 'missing' && reply !== undefined)) return;
      const mine = ++seq;
      reading = true;
      source.read(profileId).then(tiers => {
        if (mine !== seq || scopeOf(profileId) !== scope) return;
        reply = tiers; reading = false;
        for (const fn of listeners) fn();
      }, () => { if (mine === seq) reading = false; });
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
}
