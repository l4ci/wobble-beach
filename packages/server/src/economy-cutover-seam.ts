import type { AppDeps } from './app';

/**
 * Stand-in for #1518 (plan T1 of #1347) until it lands on main: the part of its planned interface the save fence (#1516) reads.
 * T1 owns the epoch, the opening and the store; when it merges, this file goes and the fence imports T1's `economyLive`.
 */
export interface CutoverEpoch { epoch: number; openedAt: number; closedAt: number | null; boundaryId: number }
export interface EconomyCutoverStore { epoch(): Promise<CutoverEpoch | null> }

/**
 * Live means both: the server env `ECONOMY_LIVE=1` (with the match routes, `MATCH_VERIFY=1`) and an open epoch. Either missing,
 * the save routes behave as before the cutover. A failing epoch read throws: a save is never stored unfenced by accident.
 */
export async function economyLive(deps: Pick<AppDeps, 'matches' | 'economyCutover'>): Promise<boolean> {
  if (deps.matches?.enabled !== true || deps.matches.economyLive !== true || !deps.economyCutover) return false;
  const epoch = await deps.economyCutover.epoch();
  return epoch !== null && epoch.closedAt === null;
}
