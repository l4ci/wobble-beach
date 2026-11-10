import { describe, expect, it } from 'vitest';
import { BALL_STYLE_COUNT } from '../../../src/config/constants';
import { BALL_STYLES } from '../../../src/render/ball-styles';

describe('BALL_STYLES', () => {
  it('appends the logo after all 14 existing styles without shifting saved indices', () => {
    expect(BALL_STYLE_COUNT).toBe(19);
    expect(BALL_STYLES[14]?.name).toBe('Wobble Beach');
    expect(BALL_STYLES.slice(0, 14).map(s => s.name)).toEqual(['Klassisch 18 Panels', 'Swirl', 'Beach Tricolor', 'Panel Mix', 'Retro Leder', 'Sunset Bands', 'Fußball', 'Basketball', 'Tennisball', 'Wassermelone', 'Regenbogen', 'Planet Erde', 'Smiley', 'Donut']);
  });
});
