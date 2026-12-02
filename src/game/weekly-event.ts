import { eventForWeek, isEventPlaylist, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import type { Session } from './state';
import { careerMatch } from './career';

/** The app checks admission/expiry; game captures a canonical immutable snapshot without a clock. */
export function selectWeeklyEvent(session: Session, event: WeeklyEventDescriptor, level: number): void {
  if (!Number.isInteger(level) || level < 0 || level > 2) throw new RangeError('Invalid weekly event bot level');
  const canonical = isEventPlaylist(event) ? eventForWeek(event.weekId) : null;
  if (!canonical) throw new Error('Invalid weekly event identity');
  session.weeklyEvent = canonical;
  session.careerOpponent = null;
  session.mode = 'bot';
  session.eventBotLevel = level;
}

/** Ordinary mode selection and leaving the match discard only the transient event context. */
export function clearWeeklyEvent(session: Session): void {
  session.weeklyEvent = null;
  session.eventBotLevel = null;
}

/** Event and career difficulty are match context; the ordinary saved preference stays untouched. */
export function effectiveBotLevel(session: Session): number {
  const career = careerMatch(session);
  if (career) return career.level;
  return session.mode === 'bot' && session.weeklyEvent !== null
    ? session.eventBotLevel ?? session.level
    : session.level;
}
