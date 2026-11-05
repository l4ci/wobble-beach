/** Stable cosmetic IDs; order is the frozen legacy renderer-index mapping. */
export const BALL_IDS = [
  'ball:white', 'ball:swirl', 'ball:beach', 'ball:panels', 'ball:leather',
  'ball:sunset', 'ball:football', 'ball:basketball', 'ball:tennis', 'ball:watermelon',
  'ball:rainbow', 'ball:earth', 'ball:smiley', 'ball:donut', 'ball:logo',
] as const;
export type BallId = typeof BALL_IDS[number];
export const DEFAULT_BALL: BallId = 'ball:logo';
export const BALL_EQUIPMENT_VERSION = 1;
export interface BallItem { id: BallId; kind: 'ball'; style: number; price: number }
export const BALL_ITEMS: readonly BallItem[] = BALL_IDS.map((id, style) => ({ id, kind: 'ball', style, price: id === DEFAULT_BALL ? 0 : 100 }));
const BY_ID = new Map<string, BallItem>(BALL_ITEMS.map(item => [item.id, item]));
export const ballById = (id: string): BallItem | undefined => BY_ID.get(id);
export const isBallId = (id: unknown): id is BallId => typeof id === 'string' && BY_ID.has(id);
export const legacyBall = (value: unknown): BallId | undefined => typeof value === 'number' && Number.isInteger(value) && value >= 0 ? BALL_IDS[value] : undefined;
export const ballStyleIndex = (id: BallId): number => BY_ID.get(id)?.style ?? BALL_IDS.indexOf(DEFAULT_BALL);
export function equippedBall(profile: { ball: unknown; inventory: readonly string[] } | null | undefined): BallId {
  return profile && isBallId(profile.ball) && profile.inventory.includes(profile.ball) ? profile.ball : DEFAULT_BALL;
}
