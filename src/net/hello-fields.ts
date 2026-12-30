import { isBallId } from '../config/balls';
import { DIFF } from '../config/difficulty';
import { isMovesRules, MOVES_STANDARD, sameMoves } from '../config/moves';
import type { RuleInputs, TeamRules } from '../config/rules';
import { onlineTeam, type TeamOnline } from '../config/team';
import { TEAM_VERSION } from '../sim/tower-port';
import { isObj, isPublicId, pickCustomRules, playerName } from '@wobble/shared/protocol';
import type { Cosmetics } from './protocol';

/** The checks of what a hello carries. Apart from the handshake, because a page that comes back reads its own record with them (#2964). */
const MAX_COLOR = 24, MAX_SKIN_ID = 32, MAX_PARTS = 16;
export const oneOf = <T>(list: readonly T[], v: unknown): v is T => list.includes(v as T);


/** Never throws, whatever arrives. */
export const isLineUp = (v: { seats: unknown; level: unknown }): v is TeamOnline => Array.isArray(v.seats) && v.seats.length === 2 && v.seats.every(p => oneOf([0, 1, 2, 3], p))
  && v.seats[0] !== v.seats[1] && Number.isInteger(v.level) && DIFF[v.level as number] !== undefined;
/** The line-up from a hello: a version this build plays, two places for two people, and bots exactly on the others. */
function parseTeam(v: unknown): TeamRules | null {
  if (!isObj(v) || v.v !== TEAM_VERSION || !isObj(v.online) || !isLineUp(v.online as { seats: unknown; level: unknown })) return null;
  const team = onlineTeam(TEAM_VERSION, v.online as unknown as TeamOnline);
  const { bots } = v;
  return Array.isArray(bots) && bots.length === team.bots.length && team.bots.every((b, p) => bots[p] === b) ? team : null;
}

/** Online rules from a hello, strict (a Bonus Run is never online): every Custom field present and one of its allowed values (the table in `@wobble/shared`). */
export function parseRules(v: unknown): RuleInputs | null {
  if (!isObj(v) || v.mode !== 'online' || typeof v.turbo !== 'boolean' || (v.setsMode !== 1 && v.setsMode !== 3 && v.setsMode !== 5) || !isObj(v.custom) || v.run !== undefined) return null;
  if (v.moves !== undefined && !isMovesRules(v.moves)) return null;   // the playtest moves (#2982): a version this build plays, every number in its range (#3063)
  const custom = pickCustomRules(v.custom, false);
  if (v.team !== undefined) {   // two against two (#3000) has one set of rules; anything else is refused, never played as one against one
    const team = parseTeam(v.team);
    if (!team || !custom || custom.on || v.turbo || v.setsMode !== 1 || !isMovesRules(v.moves) || !sameMoves(v.moves, MOVES_STANDARD)) return null;
    return { mode: 'online', turbo: false, setsMode: 1, custom, moves: MOVES_STANDARD, team };
  }
  return custom && { mode: 'online', turbo: v.turbo, setsMode: v.setsMode, custom, ...(v.moves === undefined ? {} : { moves: typeof v.moves === 'object' ? { ...v.moves } : v.moves }) };
}

/** Ball IDs must exist; the name follows the shared player-name rule (stripped, refused when empty or too long); skin shape only: whether the skin id exists is `resolveSkin`'s call (D31). Returns a fresh copy, never the wire object. */
export function parseCosmetics(v: unknown): Cosmetics | null {
  if (!isObj(v) || !isBallId(v.ball) || typeof v.name !== 'string' || typeof v.color !== 'string' || !isObj(v.skin)) return null;
  const { id, parts } = v.skin;
  const name = playerName(v.name);
  if (name === null || v.color.length > MAX_COLOR) return null;
  if (typeof id !== 'string' || id.length > MAX_SKIN_ID || !Array.isArray(parts) || parts.length > MAX_PARTS || !parts.every(p => typeof p === 'string')) return null;
  return { ball: v.ball, name, color: v.color, skin: { id, parts: [...parts as string[]] }, country: parseCountry(v.country), level: parseLevel(v.level), ...publicIdOf(v.publicId) };
}

/** Optional display metadata degrades to neutral (`XX`/null) instead of rejecting an otherwise valid handshake. Whether the code is in the catalogue is the display layer's call. */
/** A malformed public id is dropped, never the handshake (#2365). */
export const publicIdOf = (v: unknown): { publicId?: string } => (isPublicId(v) ? { publicId: v } : {});
export const parseCountry = (v: unknown): string => typeof v === 'string' && /^[A-Z]{2}$/.test(v) ? v : 'XX';
export const parseLevel = (v: unknown): number | null => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null;
