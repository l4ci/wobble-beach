import { eventForWeek, isEventPlaylist, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import type { Session } from './state';

/** The app checks admission/expiry; game captures a canonical immutable snapshot without a clock. */
export function selectWeeklyEvent(session: Session, event: WeeklyEventDescriptor, level: number): void {
  if (!Number.isInteger(level) || level < 0 || level > 2) throw new RangeError('Invalid weekly event bot level');
  const canonical = isEventPlaylist(event) ? eventForWeek(event.weekId) : null;
  if (!canonical) throw new Error('Invalid weekly event identity');
  session.weeklyEvent = canonical;
  session.mode = 'bot';
  session.level = level;
}

/** Ordinary mode selection and leaving the match discard only the transient event context. */
export function clearWeeklyEvent(session: Session): void {
  session.weeklyEvent = null;
}
