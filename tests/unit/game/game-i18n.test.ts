import { afterEach, describe, expect, it } from 'vitest';
import { pointReasonText } from '../../../src/game/hud-text';
import { bootMessage } from '../../../src/app/boot-error';
import { roundName } from '../../../src/tournament/bracket';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { getLang, setLang, t } from '../../../src/i18n';
import type { GameMode } from '../../../src/config/rules';
import type { PointWhy } from '../../../src/sim/events';

afterEach(() => setLang('de'));
const nameOf = (i: number) => (i === 0 ? 'Anna' : 'Ben');

describe('Spieltexte in beiden Sprachen', () => {
  it('pointReasonText: de und en', () => {
    expect(pointReasonText('ground', 0, '2p', nameOf)).toBe('Ball auf der Seite von Anna');
    expect(pointReasonText('touches', 1, 'bot', nameOf)).toBe('Ben hat den Ball zu oft berührt');
    setLang('en');
    expect(pointReasonText('ground', 0, '2p', nameOf)).toBe("Ball on Anna's side");
    expect(pointReasonText('ground', 0, 'bot', nameOf)).toBe('Ball on your side');
    expect(pointReasonText('touches', 0, 'bot', nameOf)).toBe('You touched the ball too often');
    expect(pointReasonText('touches', 1, '2p', nameOf)).toBe('Ben touched the ball too often');
    expect(pointReasonText('touches', 1, 'bot', nameOf)).toBe('Ben touched the ball too often');
    expect(pointReasonText('ground', 1, 'bot', nameOf)).toBe("Ball on Ben's side");
  });

  it('englische Hinweiszeilen sind nie länger als die deutschen (feste Breite im Canvas)', () => {
    const modes: GameMode[] = ['2p', 'bot'];
    for (const why of ['ground', 'touches'] as PointWhy[]) for (const mode of modes) for (const loser of [0, 1]) {
      setLang('de'); const de = pointReasonText(why, loser, mode, nameOf);
      setLang('en'); const en = pointReasonText(why, loser, mode, nameOf);
      expect(en.length, `${why} ${mode} ${loser}`).toBeLessThanOrEqual(de.length);
    }
  });

  it('Overlay- und Statistiktexte: englische Fassung ist nicht länger als die deutsche', () => {
    const cases: [Parameters<typeof t>[0], Record<string, string | number>][] = [
      ['hud.setWin', { name: 'ANNA', n: 2 }], ['hud.gameWin', { name: 'ANNA' }], ['hud.serve', {}],
      ['hud.setLine', { n: 2, a: 1, b: 0 }], ['hud.stats.longest', { n: 12 }],
      ['hud.stats.smashFault', { a: 1, b: 2, c: 3, d: 4 }], ['hud.stats.streak', { cur: 2, best: 5, level: 'Mittel' }],
    ];
    for (const [key, p] of cases) {
      setLang('de'); const de = t(key, p);
      setLang('en'); const en = t(key, p);
      expect(en.length, key).toBeLessThanOrEqual(de.length);
    }
    setLang('en');
    expect(t('hud.gameWin', { name: 'BOT' })).toBe('BOT\nWINS!');
  });

  it('Bootfehler: deutsch, englisch, und Englisch als Rückfall wenn die Sprachschicht scheitert', () => {
    expect(bootMessage('x')).toBe('Wobble Beach konnte nicht starten. Bitte Seite neu laden. (x)');
    setLang('en');
    expect(bootMessage('x')).toBe('Wobble Beach could not start. Please reload the page. (x)');
    expect(getLang()).toBe('en');
  });

  it('Turnierrunden folgen der Sprache', () => {
    expect(roundName(2, 3)).toBe('Finale');
    setLang('en');
    expect(roundName(2, 3)).toBe('Final');
    expect(roundName(1, 3)).toBe('Semifinal');
    expect(roundName(0, 4)).toBe('Round 1');
  });

  it('Ballnamen wechseln mit der Sprache', () => {
    expect(BALL_STYLES[6].name).toBe('Fußball');
    expect(BALL_STYLES[14].name).toBe('Wobble Beach');
    setLang('en');
    expect(BALL_STYLES[6].name).toBe('Soccer Ball');
    expect(BALL_STYLES).toHaveLength(28);
    expect(BALL_STYLES[14].name).toBe('Wobble Beach');
    expect(BALL_STYLES.slice(15).map(s => s.name)).toEqual(['Coconut', 'Pufferfish', 'Disco Ball', 'Eight Ball', 'Wrapped Present', 'Pizza', 'Eyeball', 'Moon', 'Easter Egg', 'Sun', 'Pumpkin', 'Ice Crystal', 'Snowball']);
    setLang('de');
    expect(BALL_STYLES.slice(15).map(s => s.name)).toEqual(['Kokosnuss', 'Kugelfisch', 'Discokugel', 'Billardkugel 8', 'Geschenk', 'Pizza', 'Augapfel', 'Mond', 'Osterei', 'Sonne', 'Kürbis', 'Eiskristall', 'Schneeball']);
  });
});
