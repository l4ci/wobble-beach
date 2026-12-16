import type { FriendsStore } from './friends';

export const DECLINE_PURGE_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Runs `purgeDeclined` once now and then every hour (#2485), so a decline is deleted within the hour after its 30-day cooldown ends,
 * without any player action. Returns the stop function.
 */
export function startDeclinePurge(friends: Pick<FriendsStore, 'purgeDeclined'>, now: () => number = Date.now, onError: (error: unknown) => void = console.error): () => void {
  const run = () => { void friends.purgeDeclined(now()).catch(onError); };
  run();
  const timer = setInterval(run, DECLINE_PURGE_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
