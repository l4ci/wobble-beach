import { teamMatch } from './team-match';
import { runMatch } from './run-match';
import { eventForWeek, isEventPlaylist, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import type { Session } from './state';
import { careerMatch } from './career';
import { botVariant } from './match-variant';

/** The app checks admission/expiry; game captures a canonical immutable snapshot without a clock. Replaces a career context. */
export function selectWeeklyEvent(session: Session, event: WeeklyEventDescriptor, level: number): void {
  if (!Number.isInteger(level) || level < 0 || level > 2) throw new RangeError('Invalid weekly event bot level');
  const canonical = isEventPlaylist(event) ? eventForWeek(event.weekId) : null;
  if (!canonical) throw new Error('Invalid weekly event identity');
  session.matchVariant = { kind: 'event', event: canonical, level };
  session.mode = 'bot';
}

/** The weekly event the current bot match plays, or null outside one. */
export function botEvent(session: Pick<Session, 'mode' | 'matchVariant'>): WeeklyEventDescriptor | null {
  const v = botVariant(session);
  return v?.kind === 'event' ? v.event : null;
}

/** Event and career difficulty are match context; the ordinary saved preference stays untouched. */
export function effectiveBotLevel(session: Session): number {
  if (session.resumedRules && session.mode === 'bot') return session.resumedRules.level ?? 1;   // a continued match (#2407)
  const v = teamMatch(session) ?? botVariant(session);
  return v?.kind === 'team' || v?.kind === 'event' || v?.kind === 'playtest' ? v.level : careerMatch(session)?.level ?? runMatch(session)?.rival.level ?? session.level;
}
