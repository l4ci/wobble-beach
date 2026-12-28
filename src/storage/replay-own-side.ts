import { peopleSide } from '../config/team';
import type { Side } from '../sim/types';
import type { ReplayDoc } from './replay-codec';

/**
 * The player's side of a replay: the stored own side (#2641), the side of the people in a team match (#3000), or the left side in a
 * bot match, where the player always is. Null for people on both sides, bots only and tournament matches recorded before #2641. Its own file, so its readers do not load the codec.
 */
export const replayOwnSide = (doc: ReplayDoc): Side | null => doc.ownSide ?? (doc.rules.team ? peopleSide(doc.rules.team.bots) : doc.rules.mode === 'bot' ? 0 : null);
