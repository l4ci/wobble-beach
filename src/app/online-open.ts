import type { ChallengeView } from '../ui/contracts/challenges';
import type { CupPhase } from '../ui/contracts/online-tournament';
import type { OnlineView } from '../config/online-view';

/** An online room, search or match of this page: from the wait for the other side until the match is left, a rematch included. */
export const onlineViewOpen = (o: Pick<OnlineView, 'phase' | 'conn'>): boolean =>
  o.phase !== 'idle' || o.conn.phase === 'waiting' || o.conn.phase === 'connecting' || o.conn.phase === 'found';

const ASKING: ReadonlySet<ChallengeView['state']> = new Set(['choosing', 'sending', 'waiting', 'incoming', 'accepted']);

/** Anything online where another player may still arrive or play: a hidden tab keeps its sound engine then (#3170). */
export const onlineOpen = (o: Pick<OnlineView, 'phase' | 'conn'>, challenge: ChallengeView['state'], cup: CupPhase): boolean =>
  onlineViewOpen(o) || ASKING.has(challenge) || cup === 'connecting' || cup === 'room' || cup === 'running';
