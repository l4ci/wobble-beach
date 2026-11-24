import type { MatchDeclared } from '@wobble/shared/protocol';
import { calendarAt } from '../../profile/quest-calendar';

/** The cosmetics a seat claims at match start: head, parts, colour and ball. */
export interface DeclaredCosmetics { skin: { id: string; parts: readonly string[] }; color: string; ball: string }

/**
 * What a seat claims when it takes or joins a match ticket (online and local alike): its loadout and the quest periods the
 * match would count towards. The server stores it unverified.
 */
export function declaredOf(c: DeclaredCosmetics, wallNow: number): MatchDeclared {
  const cal = calendarAt(wallNow, Intl.DateTimeFormat().resolvedOptions().timeZone);
  return { loadout: { skin: c.skin.id, parts: [...c.skin.parts], color: c.color, ball: c.ball }, questPeriod: { daily: cal.day, weekly: cal.week } };
}
