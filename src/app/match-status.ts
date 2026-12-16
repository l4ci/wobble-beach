import { effectiveBotLevel } from '../game/weekly-event';
import { accessibleBotLabel, botDifficultyName } from '../profile/bot-label';
import type { MatchStatusView } from '../ui/components/match-status';
import type { AppState } from '../game/state';
import { effSets, isBot, matchConfig, nameOf } from '../game/session';
import { matchPointSides } from '../sim/rules';

/** Only confirmed state crosses into the semantic UI, including on the guest peer. */
export function matchStatusView(app: AppState): MatchStatusView {
  const s = app.session, m = s.match;
  return {
    identity: s.matchIdentity,
    active: s.matchIdentity > 0 && !s.attract && m.phase !== 'menu' && m.phase !== 'tourney',   // the attract match announces no score
    maxSets: effSets(app), score: m.score, sets: m.sets, setScores: m.setScores,
    server: m.server, over: m.phase === 'over', matchPoint: m.phase === 'point' ? matchPointSides(m, matchConfig(app)) : [],
    names: [0, 1].map(i => isBot(app, i) ? accessibleBotLabel(nameOf(app, i), botDifficultyName(effectiveBotLevel(s))) : nameOf(app, i)) as [string, string],
  };
}
