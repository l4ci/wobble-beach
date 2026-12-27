import type { LinkView } from '../ui/components/link-status';
import type { AppState } from '../game/state';

const INACTIVE: LinkView = { active: false, rttMs: null, jitterMs: null, waiting: false, waitMs: 0, waitPhases: 0 };

/** A running online match, the only time with a link to show. */
export const linkRunning = ({ session: s }: AppState): boolean => s.mode === 'online' && s.online.phase === 'playing' && !!s.online.runner && s.match.phase !== 'over';

/** How many people watch the running online match (#2895); 0 outside of one. */
export const matchViewers = (app: AppState, viewers = 0): number => (linkRunning(app) ? viewers : 0);

/** Only a running online match has a link to show; offline, local and bot matches, pauses and the end read as inactive. */
export function linkView(app: AppState): LinkView {
  const { runner } = app.session.online;
  if (!runner || !linkRunning(app)) return INACTIVE;
  const n = runner.netStats();
  return { active: true, rttMs: n.rttMs, jitterMs: n.jitterMs, waiting: n.waiting, waitMs: n.waitMs, waitPhases: n.waitPhases };
}
