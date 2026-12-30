import { teamMatch } from './team-match';
import type { ColorName } from '../data/colors';
import type { Arena } from '../config/arenas';
import type { BotPersonalityId } from '../config/bot-personality';
import type { RunRules } from '../config/run-bonuses';
import type { CareerOpponent } from '../data/career';
import type { Daytime } from '../config/sky';
import { botVariant } from './match-variant';
import { isPlaytest } from './playtest';
import type { Session } from './state';

/**
 * One match of a Bonus Run (#2976) as the session plays it: like a career match a transient choice, with its rules and its rival
 * already decided. The course of the run (`game/run`) stays out of here, so the first load does not carry it.
 */
export interface RunRival { /** Name and clothes only; the run never touches the career. */ readonly person: CareerOpponent; readonly color: ColorName; readonly style: BotPersonalityId; readonly level: number; readonly arena: Arena; readonly daytime: Daytime }
export interface RunMatch { /** Of the run, which is not the seed of the match. */ readonly seed: number; /** The Second Chance was used before this match: the lost match and its repeat have the same step and picks. */ readonly again?: boolean; readonly rules: RunRules; readonly rival: RunRival }
/** How a run match was left: played to its end, given up, or closed before anything counted. */
export interface RunOutcome { readonly end: 'won' | 'lost' | 'gaveUp' | 'left'; readonly score: readonly [number, number] }

export function selectRunMatch(session: Session, match: RunMatch): void {
  session.matchVariant = { kind: 'run', ...match };
  session.mode = 'bot';
  session.botsPrepared = false;   // the next start dresses the bot as the rival
}
/** The run match the current bot match is, or null. */
export function runMatch(session: Pick<Session, 'mode' | 'matchVariant'>): RunMatch | null {
  const v = botVariant(session);
  return v?.kind === 'run' ? v : null;
}
/** A match that stays out of history, streaks and scores. Quests and achievements still count a match of a run (#3099). A playtest (#2982), a match of a run or a team match (#3000). */
export const offRecord = (session: Parameters<typeof isPlaytest>[0] & Parameters<typeof teamMatch>[0]): boolean => isPlaytest(session) || runMatch(session) !== null || teamMatch(session) !== null;

/** What the run learns when its match is left; read before the session forgets it. */
export function runOutcome(s: Pick<Session, 'match' | 'giveUp' | 'pausedFrom'>): RunOutcome {
  const { phase, sets, score, setScores } = s.match, [a, b] = setScores[0] ?? score;
  const over = phase === 'over' || (phase === 'paused' && s.pausedFrom === 'over');   // a finished match can be paused too
  return { end: s.giveUp ? 'gaveUp' : !over ? 'left' : sets[0] > sets[1] ? 'won' : 'lost', score: [a, b] };
}
