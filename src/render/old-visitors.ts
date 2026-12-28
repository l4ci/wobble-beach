import type * as Drawings from './gimmicks';

export { drawKiteBoats } from './gimmicks/kite';

/**
 * The drawings of the visitors (birds, boats, crabs) on the old beach. The painted arenas draw their own, and every match and menu
 * has one, so these load after the menu (#3046). Two places still show them: a replay from before the arenas, whose viewer waits
 * for them, and the old beach that stands in while the arena art is late. Until they are here that beach has no visitors.
 */
type OldVisitors = Pick<typeof Drawings, 'drawSandGimmicks' | 'drawSeaGimmicks' | 'drawSkyGimmicks'>;
let drawings: OldVisitors | undefined;
/** Fetches them once; a failed fetch is tried again by the next call. */
export async function loadOldVisitors(): Promise<void> { drawings ??= await import('./gimmicks'); }

export const drawSandGimmicks: OldVisitors['drawSandGimmicks'] = (...args) => { drawings?.drawSandGimmicks(...args); };
export const drawSeaGimmicks: OldVisitors['drawSeaGimmicks'] = (...args) => { drawings?.drawSeaGimmicks(...args); };
export const drawSkyGimmicks: OldVisitors['drawSkyGimmicks'] = (...args) => { drawings?.drawSkyGimmicks(...args); };
