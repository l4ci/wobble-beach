import { cosmeticRecord } from './cosmetic-records';
import { rarityMetadata, type Rarity } from './rarity';
import { BALL_IDS, DEFAULT_BALL, isBallId, type BallId } from '../config/balls';
import type { SeasonId } from './seasons';
export { BALL_IDS, DEFAULT_BALL, BALL_EQUIPMENT_VERSION, isBallId, legacyBall, legacyBallIndex, legacyReplayBall, type BallId } from '../config/balls';

export interface BallItem { id: BallId; kind: 'ball'; price: number; rarity?: Rarity; season?: SeasonId }
/** Balls in `BALL_IDS` order; rarity and season come from their records (`cosmetic-records.ts`). Seasonal balls are sold only in their season and hidden in the wardrobe until owned (#1236). */
export const BALL_ITEMS: readonly BallItem[] = BALL_IDS.map(id => {
  const season = cosmeticRecord(id)?.season;
  return { id, kind: 'ball', ...rarityMetadata(id), ...(season ? { season } : {}) };
});
const BY_ID = new Map<string, BallItem>(BALL_ITEMS.map(item => [item.id, item]));

/** The ball that stands for a theme week (#2950): the first of those sold only in `season`. A week can have more than one. */
export const weekBall = (season: SeasonId): BallItem | undefined => BALL_ITEMS.find(item => item.season === season);
export const ballById = (id: string): BallItem | undefined => BY_ID.get(id);
export function equippedBall(profile: { ball: unknown; inventory: readonly string[] } | null | undefined): BallId {
  return profile && isBallId(profile.ball) && profile.inventory.includes(profile.ball) ? profile.ball : DEFAULT_BALL;
}
