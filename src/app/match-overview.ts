import { effectiveBotLevel } from '../game/weekly-event';
import type { AppState } from '../game/state';
import { customRulesOn, effCustom, effSets, isBot, nameOf, speedFactor } from '../game/session';
import type { MatchOverview, MatchParticipant } from '../ui/context';

/** Uses the same identities and effective rules as the running simulation/HUD. */
export function matchOverview(app: AppState): MatchOverview {
  const s = app.session;
  const participant = (i: 0 | 1): MatchParticipant => ({
    name: nameOf(app, i), color: s.match.blobs[i].color,
    difficulty: isBot(app, i) ? effectiveBotLevel(s) : null,
    personality: isBot(app, i) ? s.personality[i] : null,
  });
  return { participants: [participant(0), participant(1)], maxSets: effSets(app), speedFactor: speedFactor(app), custom: customRulesOn(app), customRules: effCustom(app) };
}
