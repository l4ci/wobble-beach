/** Stable cosmetic IDs; order is the frozen legacy renderer-index mapping. */
export const BALL_IDS = [
  'ball:white', 'ball:swirl', 'ball:beach', 'ball:panels', 'ball:leather',
  'ball:sunset', 'ball:football', 'ball:basketball', 'ball:tennis', 'ball:watermelon',
  'ball:rainbow', 'ball:earth', 'ball:smiley', 'ball:donut', 'ball:logo',
  'ball:coconut', 'ball:pufferfish', 'ball:disco', 'ball:eight', 'ball:present',
  'ball:pizza',
  'ball:eyeball',
  'ball:moon',
  'ball:easteregg',
  'ball:sun',
  'ball:pumpkin',
  'ball:icecrystal',
  'ball:snowball',
  'ball:citrus',
  'ball:compass',
  'ball:golf',
  'ball:robot',
  'ball:hearts', 'ball:fireworks', 'ball:luckycoin', 'ball:sushi', 'ball:dragonfruit', 'ball:lollipop',
  'ball:stitched', 'ball:bowling', 'ball:marble', 'ball:vinyl', 'ball:yarn', 'ball:turtle', 'ball:ladybird',
  'ball:hedgehog', 'ball:galaxy', 'ball:ringedplanet', 'ball:saucer', 'ball:honeycomb', 'ball:dragonegg', 'ball:tyre', 'ball:haybale', 'ball:fossil', 'ball:frogking',
  'ball:comet', 'ball:icecomet', 'ball:porthole', 'ball:pearl', 'ball:rosette', 'ball:maskedball', 'ball:pocketwatch', 'ball:blossom', 'ball:palm', 'ball:leaf',
] as const;
/** Frozen numeric choices of the historical save format; appended skins use owned string IDs. */
export const LEGACY_BALL_COUNT = 19;
export type BallId = typeof BALL_IDS[number];
export const DEFAULT_BALL: BallId = 'ball:logo';
/**
 * Version of the stored inventory format. The wire field is still called `ballEquipmentVersion`; it now versions the whole inventory.
 * 1 added ball equipment; 2 adds colour ownership (`color:<Name>` inventory ids).
 */
export const BALL_EQUIPMENT_VERSION = 2;

export const isBallId = (id: unknown): id is BallId => typeof id === 'string' && (BALL_IDS as readonly string[]).includes(id);
/** Only the 19 historical numeric choices migrate; new skins require explicit ownership. */
export const legacyBall = (value: unknown): BallId | undefined => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < LEGACY_BALL_COUNT ? BALL_IDS[value] : undefined;
/** Replays keep a numeric `ballStyle` field: the ball's position in the frozen BALL_IDS order. */
export const legacyBallIndex = (id: BallId): number => {
  const index = BALL_IDS.indexOf(id);
  return index >= 0 ? index : BALL_IDS.indexOf(DEFAULT_BALL);
};
/** Reads the numeric `ballStyle` of a replay recorded before `ballBySide`; an unknown index shows the first ball. */
export const legacyReplayBall = (index: number): BallId => BALL_IDS[index] ?? BALL_IDS[0];
