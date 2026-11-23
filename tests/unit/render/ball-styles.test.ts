import { afterEach, describe, expect, it } from 'vitest';
import { BALL_IDS } from '../../../src/config/balls';
import { setLang, t } from '../../../src/i18n';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { normProfile } from '../../../src/storage/profile-codec';
import { ballKey } from '../../../src/ui/text-keys';

describe('ball styles keyed by BallId', () => {
  afterEach(() => setLang('de'));

  it('gives every BallId exactly one drawing', () => {
    expect(Object.keys(BALL_STYLES).sort()).toEqual([...BALL_IDS].sort());
    for (const id of BALL_IDS) expect(BALL_STYLES[id].draw, id).toBeTypeOf('function');
  });

  it('derives the name key from the id, so a reordered list cannot swap names', () => {
    expect(ballKey('ball:snowball')).toBe('ball.snowball');
    expect(t(ballKey('ball:football'))).toBe('Fußball');
    expect(t(ballKey('ball:logo'))).toBe('Wobble Beach');
    setLang('en');
    expect(t(ballKey('ball:football'))).toBe('Soccer Ball');
    expect(t(ballKey('ball:snowball'))).toBe('Snowball');
  });

  it('loads an old profile that saved its ball as a numeric index', () => {
    const loaded = normProfile({ name: 'Old', ball: 6, inventory: ['bumps'] }, () => 'p')!;
    expect(loaded.ball).toBe('ball:football');
    expect(BALL_STYLES[loaded.ball as 'ball:football']).toBeDefined();
    expect(t(ballKey('ball:football'))).toBe('Fußball');
  });
});
