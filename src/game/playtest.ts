import { botVariant } from './match-variant';
import type { Session } from './state';

/** A playtest match against the bot (#2982): like a career match a transient choice of this match; the saved settings stay untouched. */
export function selectPlaytest(session: Session, level: number): void {
  if (!Number.isInteger(level) || level < 0 || level > 2) throw new RangeError('Invalid playtest bot level');
  session.matchVariant = { kind: 'playtest', level };   // replaces a career match or a weekly event
  session.mode = 'bot';
}

/** The bot level of the playtest match now playing, or null outside a playtest. */
export function playtestLevel(session: Pick<Session, 'mode' | 'matchVariant'>): number | null {
  const v = botVariant(session);
  return v?.kind === 'playtest' ? v.level : null;
}
