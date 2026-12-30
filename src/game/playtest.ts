import { botVariant } from './match-variant';
import { QUICK_RULES, type RuleInputs } from '../config/rules';
import { isMovesRules, MOVES_STANDARD, type MovesRules } from '../config/moves';
import type { Session, TrialMatch } from './state';

const activeMoves = (s: Pick<Session, 'playtestNumbers'>): MovesRules => s.playtestNumbers ?? MOVES_STANDARD;

/** A playtest match against the bot (#2982): like a career match a transient choice of this match; the saved settings stay untouched. */
export function selectPlaytest(session: Session, level: number): void {
  if (!Number.isInteger(level) || level < 0 || level > 2) throw new RangeError('Invalid playtest bot level');
  session.matchVariant = { kind: 'playtest', level, moves: activeMoves(session) };   // replaces a career match or a weekly event
  session.mode = 'bot';
}

/** The bot of a trial: the middle one. */
export const TRIAL_LEVEL = 1;
/** An admin tries numbers before they are saved (#3065): a playtest match on this device only. It asks for no ticket and settles nothing. */
export function selectTrial(session: Session, trial: TrialMatch): void {
  if (!isMovesRules(trial.typed) || !isMovesRules(trial.now)) throw new RangeError('Invalid numbers of the moves');
  selectPlaytest(session, TRIAL_LEVEL);
  session.matchVariant = { kind: 'playtest', level: TRIAL_LEVEL, moves: trial[trial.plays], trial };
}
/** The trial now playing, or null in every other match. */
export function trialMatch(session: Pick<Session, 'mode' | 'matchVariant'>): TrialMatch | null {
  const v = botVariant(session);
  return v?.kind === 'playtest' ? v.trial ?? null : null;
}
/** The numbers of a playtest match against the bot. */
export function playtestMoves(session: Pick<Session, 'mode' | 'matchVariant'>): MovesRules {
  const v = botVariant(session);
  return v?.kind === 'playtest' ? v.moves : MOVES_STANDARD;
}
/** A rematch is a new match: it plays the numbers that are active now (#3065). A trial keeps its own. */
export function renewPlaytest(session: Session): void {
  const level = playtestLevel(session);
  if (level !== null && !trialMatch(session)) selectPlaytest(session, level);
}

/** The rules of an online playtest (#2982): those of the quick match, with the moves. */
export const PLAYTEST_RULES: RuleInputs = { ...QUICK_RULES, moves: MOVES_STANDARD };
/** The same with the numbers that are active now (#3065). */
export const playtestRules = (session: Pick<Session, 'playtestNumbers'>): RuleInputs => ({ ...PLAYTEST_RULES, moves: activeMoves(session) });

/** Whether the match now playing is a playtest: against the bot, or online with the moves in the rules both sides agreed on. Two against two (#3000) always has the moves and is none. */
export function isPlaytest(session: Pick<Session, 'mode' | 'matchVariant'> & { online: { rules: Pick<RuleInputs, 'moves' | 'team'> } }): boolean {
  return session.mode === 'online' ? session.online.rules.moves !== undefined && !session.online.rules.team : playtestLevel(session) !== null;
}

/** The numbers the match now playing uses, where `isPlaytest` holds. */
export const playedMoves = (session: Pick<Session, 'mode' | 'matchVariant'> & { online: { rules: Pick<RuleInputs, 'moves'> } }): MovesRules =>
  session.mode === 'online' ? session.online.rules.moves ?? MOVES_STANDARD : playtestMoves(session);

/** An online playtest that was played to its end, or one that was not; null for every other match. */
export function onlinePlaytest(session: Session): 'finished' | 'open' | null {
  if (session.mode !== 'online' || !isPlaytest(session)) return null;
  return session.online.phase === 'ended' && session.online.endReason === 'over' ? 'finished' : 'open';
}

/** The bot level of the playtest match now playing, or null outside a playtest. */
export function playtestLevel(session: Pick<Session, 'mode' | 'matchVariant'>): number | null {
  const v = botVariant(session);
  return v?.kind === 'playtest' ? v.level : null;
}
