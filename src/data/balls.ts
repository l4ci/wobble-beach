import { rarityMetadata, type Rarity } from './rarity';
import { BALL_IDS, DEFAULT_BALL, isBallId, type BallId } from '../config/balls';
import type { SeasonId } from './seasons';
export { BALL_IDS, DEFAULT_BALL, BALL_EQUIPMENT_VERSION, isBallId, legacyBall, ballStyleIndex, type BallId } from '../config/balls';

export interface BallItem { id: BallId; kind: 'ball'; style: number; price: number; rarity?: Rarity; season?: SeasonId }
/** Seasonal balls: sold only in their season, hidden in the wardrobe until owned (#1236). One ball per line. */
const BALL_SEASONS: Readonly<Partial<Record<BallId, SeasonId>>> = {
  'ball:present': 'winter',
  'ball:easteregg': 'easter',
  'ball:sun': 'midsummer',
  'ball:pumpkin': 'halloween',
  'ball:icecrystal': 'winter',
  'ball:snowball': 'winter',
};
export const BALL_ITEMS: readonly BallItem[] = BALL_IDS.map((id, style) => {
  const season = BALL_SEASONS[id];
  return { id, kind: 'ball', style, ...rarityMetadata(id), ...(season ? { season } : {}) };
});
const BY_ID = new Map<string, BallItem>(BALL_ITEMS.map(item => [item.id, item]));
export const ballById = (id: string): BallItem | undefined => BY_ID.get(id);
export function equippedBall(profile: { ball: unknown; inventory: readonly string[] } | null | undefined): BallId {
  return profile && isBallId(profile.ball) && profile.inventory.includes(profile.ball) ? profile.ball : DEFAULT_BALL;
}
