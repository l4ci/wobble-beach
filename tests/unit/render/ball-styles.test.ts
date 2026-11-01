import { describe, expect, it } from 'vitest';
import { BALL_STYLE_COUNT } from '../../../src/config/constants';
import { BALL_STYLES } from '../../../src/render/ball-styles';

describe('BALL_STYLES', () => {
  it('matches BALL_STYLE_COUNT', () => {
    expect(BALL_STYLES.length).toBe(BALL_STYLE_COUNT);
  });
  it('every style has a name and a draw function', () => {
    for (const s of BALL_STYLES) {
      expect(s.name.length).toBeGreaterThan(0);
      expect(typeof s.draw).toBe('function');
    }
  });
});
