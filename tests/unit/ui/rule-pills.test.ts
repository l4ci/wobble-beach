import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { CUSTOM_DEFAULT, QUICK_RULES, type RuleInputs } from '../../../src/config/rules';
import { ruleChanges, rulePills } from '../../../src/ui/components/rule-pills';

afterEach(() => setLang('de'));

const pillCount = (html: string): number => html.match(/class="pill"/g)?.length ?? 0;
const custom = (over: Partial<RuleInputs['custom']>): RuleInputs => ({ ...QUICK_RULES, custom: { ...CUSTOM_DEFAULT, on: true, ...over } });

describe('rulePills (#1623)', () => {
  it('shows no pill for the default rules', () => {
    expect(ruleChanges(QUICK_RULES)).toEqual([]);
    expect(rulePills(ruleChanges(QUICK_RULES))).toBe('');
    expect(rulePills(ruleChanges(custom({})))).toBe('');
  });
  it('shows one pill per changed rule', () => {
    setLang('en');
    expect(ruleChanges({ ...QUICK_RULES, turbo: true }).map(p => p.label)).toEqual(['Turbo']);
    expect(ruleChanges({ ...QUICK_RULES, turbo: true, setsMode: 3 }).map(p => p.label)).toEqual(['Turbo', 'Best of 3']);
    expect(pillCount(rulePills(ruleChanges({ ...QUICK_RULES, setsMode: 5 })))).toBe(1);
    const all = custom({ speed: 1.5, sets: 3, points: 21, deuce: false, gravity: 0.55, ball: 1.6, touches: 99 });
    expect(ruleChanges(all).map(p => p.label)).toEqual(['Speed ×1.5', 'Best of 3', 'to 21', 'without lead', 'Gravity ×0.55', 'Ball ×1.6', 'Touches ∞']);
    expect(pillCount(rulePills(ruleChanges(all)))).toBe(7);
    expect(pillCount(rulePills(ruleChanges(custom({ gravity: 1.4 }))))).toBe(1);
  });
  it('draws the rule icon where the rule has one and escapes the text', () => {
    const turbo = rulePills(ruleChanges({ ...QUICK_RULES, turbo: true }));
    expect(turbo).toContain('class="inline-icon"');
    expect(rulePills([{ label: '<b>' }])).toContain('&lt;b&gt;');
  });
});
