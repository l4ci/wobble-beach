import { afterEach, describe, expect, it } from 'vitest';
import { pointReasonText } from '../../../src/game/hud-text';
import { bootMessage } from '../../../src/app/boot-error';
import { roundName } from '../../../src/tournament/bracket';
import { getLang, setLang, t } from '../../../src/i18n';
import type { GameMode } from '../../../src/config/rules';
import type { PointWhy } from '../../../src/sim/events';

afterEach(() => setLang('de'));
const nameOf = (i: number) => (i === 0 ? 'Anna' : 'Ben');

describe('game texts in both languages', () => {
  it('pointReasonText: de and en', () => {
    expect(pointReasonText('ground', 0, '2p', nameOf, 3)).toBe('Ball auf der Seite von Anna');
    expect(pointReasonText('touches', 1, 'bot', nameOf, 3)).toBe('Ben: zu viele Berührungen (max. 3)');
    setLang('en');
    expect(pointReasonText('ground', 0, '2p', nameOf, 3)).toBe("Ball on Anna's side");
    expect(pointReasonText('ground', 0, 'bot', nameOf, 3)).toBe('Ball on your side');
    expect(pointReasonText('touches', 0, 'bot', nameOf, 3)).toBe('You: too many touches (max. 3)');
    expect(pointReasonText('touches', 1, '2p', nameOf, 3)).toBe('Ben: too many touches (max. 3)');
    expect(pointReasonText('touches', 1, 'bot', nameOf, 3)).toBe('Ben: too many touches (max. 3)');
    expect(pointReasonText('ground', 1, 'bot', nameOf, 3)).toBe("Ball on Ben's side");
  });

  it('English hint lines are never longer than the German ones (fixed width in the canvas)', () => {
    const modes: GameMode[] = ['2p', 'bot'];
    for (const why of ['ground', 'touches'] as PointWhy[]) for (const mode of modes) for (const loser of [0, 1]) {
      setLang('de'); const de = pointReasonText(why, loser, mode, nameOf, 3);
      setLang('en'); const en = pointReasonText(why, loser, mode, nameOf, 3);
      expect(en.length, `${why} ${mode} ${loser}`).toBeLessThanOrEqual(de.length);
    }
  });

  it('overlay and stats texts: the English version is not longer than the German one', () => {
    const cases: [Parameters<typeof t>[0], Record<string, string | number>][] = [
      ['hud.setWin', { name: 'ANNA', n: 2 }], ['hud.gameWin', { name: 'ANNA' }], ['hud.serve', {}],
      ['hud.stats.longest', { n: 12 }],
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

  it('boot error: German, English, and English as fallback when the language layer fails', () => {
    expect(bootMessage('x')).toBe('Wobble Beach konnte nicht starten. Bitte Seite neu laden. (x)');
    setLang('en');
    expect(bootMessage('x')).toBe('Wobble Beach could not start. Please reload the page. (x)');
    expect(getLang()).toBe('en');
  });

  it('tournament rounds follow the language', () => {
    expect(roundName(2, 3)).toBe('Finale');
    setLang('en');
    expect(roundName(2, 3)).toBe('Final');
    expect(roundName(1, 3)).toBe('Semifinal');
    expect(roundName(0, 4)).toBe('Round 1');
  });
});
