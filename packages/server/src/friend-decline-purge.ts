import type { FriendsStore } from './friends';

export const DECLINE_PURGE_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Runs `purgeDeclined` once now and then every hour (#2485), so a decline is deleted within the hour after its 30-day cooldown ends,
 * without any player action. A run that deleted rows reports the count and nothing else. Returns the stop function.
 */
export function startDeclinePurge(friends: Pick<FriendsStore, 'purgeDeclined'>, now: () => number = Date.now, onError: (error: unknown) => void = console.error, onPurged: (count: number) => void = count => { if (count > 0) console.log(`declined friend requests purged: ${count}`); }): () => void {
  const run = () => { void friends.purgeDeclined(now()).then(onPurged, onError); };
  run();
  const timer = setInterval(run, DECLINE_PURGE_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
