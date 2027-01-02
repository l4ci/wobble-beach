/**
 * Whether a match counts (#3243). A new match kind gets its answers here and a row in `tests/unit/game/match-counts.test.ts`.
 */
import type { GameMode } from '../config/rules';
import { isPlaytest, trialMatch } from './playtest';
import { runMatch } from './run-match';
import type { Session } from './state';
import { ownTeamSide, teamMatch } from './team-match';

export type TicketMode = Extract<GameMode, 'bot' | '2p' | 'tournament'>;
export const isTicketMode = (m: GameMode): m is TicketMode => m === 'bot' || m === '2p' || m === 'tournament';

/**
 * Only a local bot, 2p or tournament match plays on a server ticket (#1346). Not the attract match, not a trial of numbers nobody
 * saved (#3065), so the server never hears of it, and not two against two between guests only (#3327).
 */
export const takesTicket = (s: Pick<Session, 'mode' | 'matchVariant' | 'attract'>): boolean =>
  isTicketMode(s.mode) && !s.attract && !trialMatch(s) && ownTeamSide(s) !== null;

/** A match that stays out of history, streaks and scores: a playtest (#2982), a match of a Bonus Run (#2976), or two against two online (#3000) or without the player of this device. */
export const offRecord = (s: Parameters<typeof isPlaytest>[0] & Parameters<typeof teamMatch>[0]): boolean =>
  isPlaytest(s) || runMatch(s) !== null || (teamMatch(s) !== null && typeof ownTeamSide(s) !== 'number');

/** Quests and achievements also count a match of a Bonus Run (#3099), although it is off the record. */
export const countsForQuests = (s: Parameters<typeof offRecord>[0]): boolean => !offRecord(s) || runMatch(s) !== null;
