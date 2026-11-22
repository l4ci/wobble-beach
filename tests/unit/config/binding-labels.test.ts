import { afterEach, describe, expect, it } from 'vitest';
import { buttonLabel, keyLabel } from '../../../src/config/binding-labels';
import { loadLang, setLang } from '../../../src/i18n';

afterEach(() => setLang('de'));

describe('keyLabel', () => {
  it('names letters, digits, arrows and punctuation', () => {
    expect(['KeyW', 'KeyQ', 'Digit1', 'ArrowUp', 'ArrowLeft', 'Period', 'Numpad4', 'NumpadAdd', 'F13'].map(keyLabel)).toEqual(['W', 'Q', '1', '↑', '←', '.', 'Num 4', 'Num +', 'F13']);
  });
  it('localizes Space', async () => {
    await loadLang('en'); setLang('en');
    expect(keyLabel('Space')).toBe('Space');
    await loadLang('de'); setLang('de');
    expect(keyLabel('Space')).toBe('Leertaste');
  });
});

describe('buttonLabel', () => {
  it('names the face, shoulder and d-pad buttons of the standard mapping', () => {
    expect([0, 3, 12, 13, 14, 15, 4].map(buttonLabel)).toEqual(['A', 'Y', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'LB']);
    expect(buttonLabel(30)).toBe('Btn 30');
  });
});
