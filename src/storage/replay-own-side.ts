import type { Side } from '../sim/types';
import type { ReplayDoc } from './replay-codec';

/**
 * The player's side of a replay: the stored own side (#2641), or the left side in a bot match, where the player always is. Null for
 * two players, bots only and tournament matches recorded before #2641. Its own file, so its readers do not load the codec.
 */
export const replayOwnSide = (doc: ReplayDoc): Side | null => doc.ownSide ?? (doc.rules.mode === 'bot' ? 0 : null);
