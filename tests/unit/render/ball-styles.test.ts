import { afterEach, describe, expect, it } from 'vitest';
import { BALL_IDS, ballStyleIndex } from '../../../src/config/balls';
import { setLang } from '../../../src/i18n';
import { BALL_STYLE_COUNT } from '../../../src/config/constants';
import { BALL_STYLES } from '../../../src/render/ball-styles';

describe('BALL_STYLES', () => {
  afterEach(() => setLang('de'));
  it('appends the logo after all 14 existing styles without shifting saved indices', () => {
    expect(BALL_STYLE_COUNT).toBe(23);
    expect(BALL_STYLES[14]?.name).toBe('Wobble Beach');
    expect(BALL_STYLES.slice(0, 14).map(s => s.name)).toEqual(['Klassisch 18 Panels', 'Swirl', 'Beach Tricolor', 'Panel Mix', 'Retro Leder', 'Sunset Bands', 'Fußball', 'Basketball', 'Tennisball', 'Wassermelone', 'Regenbogen', 'Planet Erde', 'Smiley', 'Donut']);
  });
  it('appends the present without remapping older ids and names it in both languages', () => {
    expect(BALL_IDS.slice(0, 19)).not.toContain('ball:present');
    expect(ballStyleIndex('ball:present')).toBe(19);
    expect(BALL_STYLES).toHaveLength(BALL_IDS.length);
    expect(BALL_STYLES[19].name).toBe('Geschenk');
    setLang('en');
    expect(BALL_STYLES[19].name).toBe('Wrapped Present');
  });
});
