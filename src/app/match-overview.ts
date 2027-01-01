import { effectiveBotLevel } from '../game/weekly-event';
import type { AppState, Session } from '../game/state';
import { defaultSkinRef } from '../config/skin';
import { COLORS } from '../data/colors';
import { teamMatch } from '../game/team-match';
import { visibleFeatures } from '../profile/features';
import { atSetBreak } from '../profile/settle';
import { customRulesOn, effCustom, effSets, isBot, nameOf, pointPlayed, speedFactor } from '../game/session';
import type { MatchOverview, MatchParticipant, MatchScore } from '../ui/context';

/** Uses the same identities and effective rules as the running simulation/HUD. */
export function matchOverview(app: AppState): MatchOverview {
  const s = app.session, team = teamMatch(s), looks = team?.looks;
  const participant = (i: 0 | 1): MatchParticipant => {
    if (!team || !looks) return onePlayer(i);
    const { color, skin } = looks[team.bots[i] && !team.bots[i + 2] ? i + 2 : i]!;   // one figure stands for a side: a person before a bot
    return { name: nameOf(app, i), color: COLORS[color][0], difficulty: null, skin: visibleFeatures(s).skins ? skin : defaultSkinRef() };
  };
  const onePlayer = (i: 0 | 1): MatchParticipant => ({
    name: nameOf(app, i), color: s.match.blobs[i].color,
    difficulty: isBot(app, i) ? effectiveBotLevel(s) : null, skin: s.skins[i],
  });
  return { participants: [participant(0), participant(1)], maxSets: effSets(app), speedFactor: speedFactor(app), custom: customRulesOn(app), customRules: effCustom(app), pointPlayed: pointPlayed(s.match), points: [s.match.score[0], s.match.score[1]], sets: [s.match.sets[0], s.match.sets[1]], ...(team ? { team: true } : {}) };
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
