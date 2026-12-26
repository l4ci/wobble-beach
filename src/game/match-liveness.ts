import { isMatchLive, isMatchPaused, isMatchPresent } from '../sim/phase-class';
import { isLive } from './match-rules';
import { isPaused } from './online-match';
import type { Session } from './state';

/**
 * What the active match is doing: the same four answers for every mode. Callers ask here instead of branching on the
 * mode and reading `S.match.phase` or `S.online.phase` themselves.
 */
export interface MatchLiveness {
  /** A match exists: it runs, waits in a pause or shows its result. Both modes read the sim phase (online, the runner writes it). */
  readonly present: boolean;
  /** Unfinished. Offline: a rally cycle runs or waits in pause. Online: every phase between start and end, pauses and reconnect included (#1295). */
  readonly live: boolean;
  /** This side holds the match in its pause menu. Offline: the pause phase, also over a finished match. Online: a local pause (`isPaused`) of a live match, which outlasts a lost link. */
  readonly paused: boolean;
  /** Finished. Offline: `over`, or paused over it. Online: `ended`. */
  readonly ended: boolean;
}

/** The session fields the answer reads; `Session` fits, and so does a snapshot. */
export interface LivenessSource {
  readonly mode: string;
  readonly pausedFrom: Session['pausedFrom'];
  readonly match: { readonly phase: string };
  readonly online: Pick<Session['online'], 'phase' | 'pauseLocal'>;
  /** The attract match behind onboarding (#1240) is scenery, not a match. */
  readonly attract?: Session['attract'];
}

export function matchLiveness(s: LivenessSource): MatchLiveness {
  if (s.attract) return { present: false, live: false, paused: false, ended: false };
  const phase = s.match.phase, present = isMatchPresent(phase);
  if (s.mode === 'online') {
    const o = s.online;
    const live = isLive(o.phase);
    return { present, live, paused: live && isPaused(o), ended: o.phase === 'ended' };
  }
  const overResult = isMatchPaused(phase) && s.pausedFrom === 'over';
  return { present, live: isMatchLive(phase) && !overResult, paused: isMatchPaused(phase), ended: phase === 'over' || overResult };
}

/** The match is on screen and moves on, or shows its result: nobody pauses it and, online, the link is there. */
export function matchRuns(s: LivenessSource, liveness: MatchLiveness = matchLiveness(s)): boolean {
  const { present, live, paused } = liveness;
  return present && !paused && (s.mode !== 'online' || !live || s.online.phase === 'playing');
}
