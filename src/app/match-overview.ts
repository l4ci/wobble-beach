import { effectiveBotLevel } from '../game/weekly-event';
import type { AppState, Session } from '../game/state';
import { atSetBreak } from '../profile/settle';
import { customRulesOn, effCustom, effSets, isBot, nameOf, pointPlayed, speedFactor } from '../game/session';
import type { MatchOverview, MatchParticipant, MatchScore } from '../ui/context';

/** Uses the same identities and effective rules as the running simulation/HUD. */
export function matchOverview(app: AppState): MatchOverview {
  const s = app.session;
  const participant = (i: 0 | 1): MatchParticipant => ({
    name: nameOf(app, i), color: s.match.blobs[i].color,
    difficulty: isBot(app, i) ? effectiveBotLevel(s) : null, skin: s.skins[i],
  });
  return { participants: [participant(0), participant(1)], maxSets: effSets(app), speedFactor: speedFactor(app), custom: customRulesOn(app), customRules: effCustom(app), pointPlayed: pointPlayed(s.match) };
}

/**
 * The result the result board reads. A played match is won by the side with more sets; a give-up (#2410) names the side that gave
 * up (or nobody, two players on one device) and shows the set running at that moment after the finished sets.
 */
export function matchScoreOf(s: Pick<Session, 'match' | 'giveUp'>): MatchScore {
  const { sets, setScores, score, stats } = s.match, g = s.giveUp;
  if (!g) return { sets, setScores, stats, result: { givenUp: false, giver: null, winner: sets[1] > sets[0] ? 1 : 0 } };
  const shown = atSetBreak({ score, setScores }) ? setScores : [...setScores, [score[0], score[1]] as const];
  return { sets, setScores: shown, stats, result: { givenUp: true, giver: g.giver, winner: g.giver === null ? null : g.giver === 0 ? 1 : 0 } };
}
