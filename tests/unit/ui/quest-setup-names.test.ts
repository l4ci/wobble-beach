import { afterEach, describe, expect, it } from 'vitest';
import { LANGS, setLang, t, type TextKey } from '../../../src/i18n';
import { QUEST_MODIFIERS } from '../../../src/profile/quest-catalogue';
import { factorText } from '../../../src/ui/components/custom-rule-rows';
import { questModifierText } from '../../../src/ui/components/quest-help';
import { questGoalKey } from '../../../src/ui/text-keys';

/** The setup row and button of each custom mode quest, as the match setup reads them (#3280). */
const SETUP = {
  'gravity 1.4': () => ['menu.setup.gravity', t('menu.setup.gravity.jupiter')],
  'gravity 0.7': () => ['menu.setup.gravity', t('menu.setup.gravity.moon')],
  'ball 0.7': () => ['menu.setup.ballSize', t('menu.setup.ball.mini')],
  'ball 1.6': () => ['menu.setup.ballSize', t('menu.setup.ball.huge')],
  'speed 1.5': () => ['menu.setup.speed', `${t('menu.setup.speed.3')}\u00a0(${factorText(1.5)})`],
  'touches 2': () => ['menu.setup.touches', '2'],
} as const;

afterEach(() => setLang('de'));

describe('custom mode quests name the setup row and button', () => {
  it.each(LANGS)('%s', lang => {
    setLang(lang);
    QUEST_MODIFIERS.forEach(([rule, value], i) => {
      const [row, choice] = SETUP[`${rule} ${value}` as keyof typeof SETUP]();
      const name = t('menu.setup.ruleValue', { row: t(row as TextKey), value: choice });
      for (const id of [`D${13 + i}`, `W${String(9 + i).padStart(2, '0')}`] as const) {
        expect(questModifierText(id), id).toBe(name);
        expect(t(questGoalKey(id as 'D13'), { modifier: questModifierText(id) }), id).toContain(name);
      }
    });
  });

  it('writes the factor with the decimal sign of the language', () => {
    setLang('de');
    expect(questModifierText('D17')).toBe('Tempo: Hyper\u00a0(1,5×)');
    setLang('en');
    expect(questModifierText('D17')).toBe('Speed: Hyper\u00a0(1.5×)');
    setLang('fr');
    expect(questModifierText('W13')).toBe('Vitesse\u00a0: Hyper\u00a0(1,5×)');
  });
});
