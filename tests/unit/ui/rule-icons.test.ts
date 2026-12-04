import { afterEach, expect, it } from 'vitest';
import { getLang, setLang, t, type TextKey } from '../../../src/i18n';
import { ruleLabel } from '../../../src/ui/components/rule-icons';
import { changedRuleRows, customSpeedKey } from '../../../src/ui/components/custom-rule-rows';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';

const initialLang = getLang();
afterEach(() => setLang(initialLang));
const mappings = [
  ['menu.setup.custom', 'rule:custom'],
  ['menu.setup.speed.0', 'achievement:turtle'],
  ['menu.setup.speed.2', 'achievement:bolt'],
  ['menu.setup.speed.3', 'rule:rocket'],
  ['menu.setup.gravity.moon', 'achievement:moon'],
  ['menu.setup.gravity.jupiter', 'rule:planet'],
  ['menu.setup.ball.huge', 'rule:basketball'],
  ['menu.setup.ball.mini', 'achievement:deadball'],
  ['menu.setup.speedTurbo', 'achievement:bolt'],
] as const;
it.each(['de', 'en'] as const)('%s keeps labels plain and supplies approved icon metadata', lang => {
  setLang(lang);
  for (const [key, id] of mappings) {
    const label = ruleLabel(key);
    expect(label.label).toBe(t(key));
    expect(label.label).not.toMatch(/🛠|🐢|⚡|🚀|🌙|🪐|🏀|🫧|<svg/);
    expect(label.icon?.id).toBe(id);
    const definition = label.icon?.registry[id];
    expect(definition && 'svg' in definition ? definition.svg : '').toContain('<svg');
  }
  expect(ruleLabel('menu.setup.standard').icon).toBeUndefined();
});
it('attaches metadata to changed gravity and ball rows and uses the same custom speed key', () => {
  const rules = { ...CUSTOM_DEFAULT, gravity: 0.55, ball: 1.6 };
  expect(changedRuleRows(rules).map(row => row.icon?.id)).toEqual(['achievement:moon', 'rule:basketball']);
  expect(customSpeedKey(1.5)).toBe('menu.setup.speed.3' satisfies TextKey);
  expect(customSpeedKey(99)).toBeNull();
});
