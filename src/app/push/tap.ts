/** What a tap on a message opens (#3210); the last four come from the reminders (#3211). `public/sw.js` lets the same paths through and nothing else. */
type PushPlace = 'invite' | 'ready' | 'friends' | 'goals' | 'season' | 'news' | 'playtest';
export type PushTap = { to: PushPlace } | { to: 'tournament'; room: string };

const HASH = /^#push=(?:(invite|ready|friends|goals|season|news|playtest)|tournament&room=([A-Za-z0-9_-]{1,64}))$/;

export function parsePushTap(hash: string): PushTap | null {
  const m = HASH.exec(hash);
  if (!m) return null;
  return m[1] ? { to: m[1] as PushPlace } : { to: 'tournament', room: m[2]! };
}

/** Reads the tap out of the address the game was opened with and removes it, before the navigation reads the hash. */
export function takePushTap(page: { href: string }, history: { state: unknown; replaceState(state: unknown, unused: string, url: string): void }): PushTap | null {
  const url = new URL(page.href);
  if (!url.hash.startsWith('#push=')) return null;
  const tap = parsePushTap(url.hash);
  url.hash = '';
  history.replaceState(history.state, '', url.href);
  return tap;
}
