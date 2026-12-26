import { arenaOf, type Arena } from '../config/arenas';
import type { Session } from './state';

/** The arena of the match on screen, live or replayed; undefined where the match has none (attract, an old replay). */
export function shownMatchArena(s: Pick<Session, 'replayPlayer' | 'arena'>): Arena | undefined {
  const doc = s.replayPlayer?.doc;
  if (!doc) return s.arena;
  return doc.scenery?.arena ?? (doc.rules.custom.on ? arenaOf(doc.rules.custom.arena, doc.seed) : undefined);
}
