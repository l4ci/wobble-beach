import { installHistory } from '../../game/online-match';
import type { sendHistory } from '../../game/online-history';
import type { createWatchBudget, createWatchStream } from './watch-stream';

/**
 * Parts of a running online match that are no condition for it: the stream for spectators (#2895) and the answer to a page that lost
 * the match (#2964). They load beside the match code (`return-app.ts`); without them the match runs, only unseen and without a way back.
 */
export interface MatchLate { createWatchBudget: typeof createWatchBudget; createWatchStream: typeof createWatchStream; sendHistory: typeof sendHistory }
let parts: MatchLate | null = null;
export const matchLate = (): MatchLate | null => parts;
export function installMatchLate(p: MatchLate): void { parts = p; installHistory(p.sendHistory); }
