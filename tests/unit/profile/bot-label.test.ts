import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { accessibleBotLabel, botDifficultyName, botLabel } from '../../../src/profile/bot-label';

afterEach(() => setLang('de'));

describe('bot labels', () => {
  it('preserves the raw name and adds only the difficulty; the robot is a drawn mark', () => {
    expect(botLabel('BeachBob', 'Schwer')).toBe('BeachBob (Schwer)');
    expect(accessibleBotLabel('BeachBob', 'Schwer')).toBe('Bot, BeachBob, Schwer');
  });

  it('translates every actual difficulty without translating the stored name', () => {
    expect([0, 1, 2].map(botDifficultyName)).toEqual(['Leicht', 'Mittel', 'Schwer']);
    setLang('en');
    expect([0, 1, 2].map(botDifficultyName)).toEqual(['Easy', 'Medium', 'Hard']);
    expect(botLabel('Sandkönig', botDifficultyName(2))).toBe('Sandkönig (Hard)');
    expect(accessibleBotLabel('Sandkönig', botDifficultyName(2))).toBe('Bot, Sandkönig, Hard');
  });

  it('does not invent a difficulty for invalid levels', () => {
    for (const level of [-1, 3, 0.5, NaN, Infinity]) {
      expect(botDifficultyName(level)).toBe('Schwierigkeit nicht verfügbar');
    }
    setLang('en');
    expect(botDifficultyName(-1)).toBe('Difficulty unavailable');
  });
});
