import { afterEach, describe, expect, it } from 'vitest';
import { pointReasonText } from '../../../src/game/hud-text';
import { loadLang, setLang } from '../../../src/i18n';
import { LANGS } from '@wobble/shared/languages';

const nameOf = (i: number) => (i === 0 ? 'Anna' : 'Ben');

afterEach(() => setLang('de'));

describe('pointReasonText (D23: German text lives in the host layer)', () => {
  it('ground, 2p: names the side the ball landed on (`loser` = 1 - winner)', () => {
    expect(pointReasonText('ground', 0, '2p', nameOf, 3)).toBe('Ball auf der Seite von Anna');
    expect(pointReasonText('ground', 1, '2p', nameOf, 3)).toBe('Ball auf der Seite von Ben');
  });
  it('ground, bot: you vs bot side', () => {
    expect(pointReasonText('ground', 0, 'bot', nameOf, 3)).toBe('Ball auf deiner Seite');
    expect(pointReasonText('ground', 1, 'bot', nameOf, 3)).toBe('Ball auf der Seite von Ben');
  });
  it('touches, 2p: name of the loser and the limit', () => {
    expect(pointReasonText('touches', 0, '2p', nameOf, 3)).toBe('Anna: zu viele Berührungen (max. 3)');
    expect(pointReasonText('touches', 1, '2p', nameOf, 3)).toBe('Ben: zu viele Berührungen (max. 3)');
  });
  it('touches, bot: "Du"/"Bot" and the limit', () => {
    expect(pointReasonText('touches', 0, 'bot', nameOf, 3)).toBe('Du: zu viele Berührungen (max. 3)');
    expect(pointReasonText('touches', 1, 'bot', nameOf, 3)).toBe('Ben: zu viele Berührungen (max. 3)');
  });
  it('touches: every language names the limit of the rules, whatever it is (#3158)', async () => {
    for (const lang of LANGS) {
      await loadLang(lang); setLang(lang);
      for (const limit of [1, 2, 3, 5]) for (const loser of [0, 1]) {
        const text = pointReasonText('touches', loser, 'bot', nameOf, limit);
        expect(text.match(/\d+/g), `${lang}: ${text}`).toEqual([String(limit)]);
      }
    }
  });
});
