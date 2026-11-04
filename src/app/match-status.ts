import type { MatchStatusView } from '../ui/components/match-status';
import type { AppState } from '../game/state';
import { effSets, nameOf } from '../game/session';

/** Only confirmed state crosses into the semantic UI, including on the guest peer. */
export function matchStatusView(app: AppState): MatchStatusView {
  const s = app.session, m = s.match;
  return {
    identity: s.matchIdentity,
    active: s.matchIdentity > 0 && m.phase !== 'menu' && m.phase !== 'tourney',
    maxSets: effSets(app), score: m.score, sets: m.sets, setScores: m.setScores,
    names: [nameOf(app, 0), nameOf(app, 1)],
  };
}
