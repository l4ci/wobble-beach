import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import type { AchievementRewardsUi } from '../ui/context';
import { joinReported, type JoinedRewards } from '../profile/server-achievements';

/** The server side of the reward tiers: who is signed in, whose economy is the server's, and the read itself. */
export interface AchievementRewardSource {
  /** The signed-in account; a change drops the cached tiers. */
  scope(): string | null;
  /** The economy mode of the profile; only `local` has no server tiers. */
  mode(profileId: string): 'local' | 'live' | 'offline';
  /** The server's tiers, null when unknown. May reject (transport). */
  read(profileId: string): Promise<AchievementRewardTiers | null>;
}

/** Both the read budget and the shared session bucket use a minute window. Null includes a refused 429. */
export const ACHIEVEMENT_READ_WAIT_MS = 60_000;

/**
 * The one owner of the server's achievement reward tiers (#1950) for the main menu badge and the achievements rows.
 * It keeps the reply of one scope (account, profile, server rewards on), drops a reply that arrives after the scope
 * or a reset moved on, allows one read at a time and tells its listeners when a reply lands. A rejected read leaves
 * no reply. Refreshes have a minute floor; failed/unknown reads hold even resets for a minute. Only later demand retries.
 */
export function createAchievementRewards(source: AchievementRewardSource): AchievementRewardsUi {
  const listeners = new Set<() => void>();
  let scope = '', reply: JoinedRewards | null | undefined, reading = false, seq = 0;
  let refreshAt = -Infinity, retryAt = -Infinity;
  const live = (profileId: string): boolean => source.mode(profileId) !== 'local';
  const scopeOf = (profileId: string): string => `${source.scope() ?? ''}/${profileId}/${live(profileId)}`;
  /** A new scope or a reset forgets the reply and orphans the read in flight. */
  function forget(next: string, keepWait = false): void {
    scope = next; reply = undefined; reading = false; seq++;
    if (!keepWait) refreshAt = retryAt = -Infinity;
  }
  return {
    tiers(profileId) {
      if (!live(profileId)) return undefined;
      return scopeOf(profileId) === scope ? reply ?? null : null;
    },
    load(profileId, when = 'missing') {
      const next = scopeOf(profileId), now = Date.now();
      if (next !== scope || when === 'reset') forget(next, next === scope);
      if (!live(profileId) || reading || now < retryAt || (when === 'refresh' && now < refreshAt)
        || (when === 'missing' && reply !== undefined && reply !== null)) return;
      const mine = ++seq;
      reading = true; refreshAt = now + ACHIEVEMENT_READ_WAIT_MS;
      source.read(profileId).then(tiers => {
        if (mine !== seq || scopeOf(profileId) !== scope) return;
        reply = tiers && joinReported(tiers); reading = false;
        if (tiers === null) retryAt = Date.now() + ACHIEVEMENT_READ_WAIT_MS;
        for (const fn of listeners) fn();
      }, () => { if (mine === seq) { reading = false; retryAt = Date.now() + ACHIEVEMENT_READ_WAIT_MS; } });
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
}
