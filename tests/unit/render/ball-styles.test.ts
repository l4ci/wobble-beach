import { afterEach, describe, expect, it } from 'vitest';
import { BALL_IDS, legacyReplayBall, type BallId } from '../../../src/config/balls';
import { setLang, t } from '../../../src/i18n';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { ballKey } from '../../../src/ui/text-keys';

describe('ball styles keyed by BallId', () => {
  afterEach(() => setLang('de'));

  it('gives every BallId exactly one drawing', () => {
    expect(Object.keys(BALL_STYLES).sort()).toEqual([...BALL_IDS].sort());
    for (const id of BALL_IDS) expect(BALL_STYLES[id].draw, id).toBeTypeOf('function');
  });

  it('lets only the present and the hedgehog leave the circle, the hedgehog by at most 8 %', () => {
    expect(BALL_IDS.filter(id => BALL_STYLES[id].overlay)).toEqual(['ball:present', 'ball:hedgehog']);
    expect(BALL_STYLES['ball:hedgehog' as BallId]?.overlayExtent).toBeLessThanOrEqual(1.08);
  });

  it('derives the name key from the id, so a reordered list cannot swap names', () => {
    expect(ballKey('ball:snowball')).toBe('ball.snowball');
    expect(t(ballKey('ball:football'))).toBe('Fußball');
    expect(t(ballKey('ball:logo'))).toBe('Wobble Beach');
    setLang('en');
    expect(t(ballKey('ball:football'))).toBe('Soccer Ball');
    expect(t(ballKey('ball:snowball'))).toBe('Snowball');
  });

  it('reads an old replay ball index in the frozen id order, and an unknown index as the first ball', () => {
    expect(legacyReplayBall(2)).toBe('ball:beach');
    expect(legacyReplayBall(27)).toBe('ball:snowball');
    for (const index of [BALL_IDS.length, 999, -1, 1.5]) expect(legacyReplayBall(index), String(index)).toBe('ball:white');
  });
});
