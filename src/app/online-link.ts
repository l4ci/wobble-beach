import type { LinkView } from '../ui/components/link-status';
import type { AppState } from '../game/state';

const INACTIVE: LinkView = { active: false, rttMs: null, jitterMs: null, waiting: false, waitMs: 0, waitPhases: 0 };

/** Only a running online match has a link to show; offline, local and bot matches, pauses and the end read as inactive. */
export function linkView(app: AppState): LinkView {
  const s = app.session, runner = s.online.runner;
  if (s.mode !== 'online' || s.online.phase !== 'playing' || !runner || s.match.phase === 'over') return INACTIVE;
  const n = runner.netStats();
  return { active: true, rttMs: n.rttMs, jitterMs: n.jitterMs, waiting: n.waiting, waitMs: n.waitMs, waitPhases: n.waitPhases };
}
