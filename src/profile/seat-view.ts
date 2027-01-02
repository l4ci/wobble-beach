import type { TeamRules } from '../config/rules';
import type { PlaceCounts, Side } from '../sim/types';

/** What a match result says per side, and in a team match also per place. */
interface CourtCounts { smashes: readonly [number, number]; touches?: readonly [number, number] | undefined; places?: PlaceCounts | undefined }

/**
 * A result as the player on `seat` of a match reads it (#3327): the side of the court they played on, and that side's touches and
 * smashes as their own only. Points, sets and the win stay the side's. Seat and side are the same in every match without a team;
 * in a team match the first seat is the player of this device, at any of the four places. The one place that knows this: every
 * reward, statistic, quest and achievement of a team match reads its result through here.
 */
export function seatView<R extends CourtCounts>(result: R, { team }: { readonly team?: Pick<TeamRules, 'own'> | undefined }, seat: Side): { side: Side; result: R } {
  const place = seat === 0 ? team?.own : undefined, { places } = result;
  if (place === undefined) return { side: seat, result };
  const side = (place & 1) as Side;
  if (!places) return { side, result };
  const own = (of: readonly [number, number], n: number): [number, number] => side === 0 ? [n, of[1]] : [of[0], n];
  return { side, result: { ...result, smashes: own(result.smashes, places.smashes[place]), ...(result.touches && { touches: own(result.touches, places.touches[place]) }) } };
}
