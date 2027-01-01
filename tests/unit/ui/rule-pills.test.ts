import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { CUSTOM_DEFAULT, QUICK_RULES, type CustomRules, type RuleInputs } from '../../../src/config/rules';
import { ruleChanges, rulePills } from '../../../src/ui/components/rule-pills';
import { CAREER } from '../../../src/data/career';
import { careerRuleInputs } from '../../../src/profile/career';
import { EVENT_PRESETS_V3 } from '@wobble/shared/protocol';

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
    const all = custom({ speed: 1.5, sets: 3, points: 21, deuce: false, gravity: 0.7, ball: 1.6, touches: 99 });
    expect(ruleChanges(all).map(p => p.label)).toEqual(['Speed: Hyper\u00a0(1.5×)', 'Best of 3', 'to 21', 'without lead', 'Gravity: Moon', 'Ball size: Huge', 'Touches ∞']);
    expect(pillCount(rulePills(ruleChanges(all)))).toBe(7);
    expect(pillCount(rulePills(ruleChanges(custom({ gravity: 1.4 }))))).toBe(1);
  });
  it('draws the rule icon where the rule has one and escapes the text', () => {
    const turbo = rulePills(ruleChanges({ ...QUICK_RULES, turbo: true }));
    expect(turbo).toContain('class="inline-icon"');
    expect(rulePills([{ label: '<b>' }])).toContain('&lt;b&gt;');
  });
});

// #1823: the career screen and the match start word a career opponent's rules as these pills do.
describe('ruleChanges with career inputs', () => {
  const ladder = CAREER.flatMap(l => l.opponents);
  it('a regular opponent names no rule', () => {
    for (const o of ladder.filter(x => !x.boss)) expect(ruleChanges(careerRuleInputs(o)), o.id).toEqual([]);
  });
  it('names every rule of every boss that differs from the default', () => {
    for (const b of ladder.filter(x => x.boss)) {
      const changed = (Object.keys(CUSTOM_DEFAULT) as (keyof CustomRules)[]).filter(k => k !== 'on' && b.rules[k] !== CUSTOM_DEFAULT[k]);
      expect(ruleChanges(careerRuleInputs(b)), b.id).toHaveLength(changed.length);
    }
    setLang('en');
    expect(ruleChanges(careerRuleInputs(CAREER[0].opponents[4])).map(p => p.label)).toEqual(['Best of 3', 'Net height ×1.3']);
    expect(ruleChanges(careerRuleInputs(CAREER[3].opponents[4])).map(p => p.label)).toEqual(['Speed: Turbo\u00a0(1.25×)', 'Best of 3', 'to 21', 'Jump power ×1.25']);
  });
});

it('every special rule of every weekly event has its own drawing beside its value (#2822)', () => {
  for (const preset of EVENT_PRESETS_V3) {
    const pills = ruleChanges({ mode: 'bot', turbo: false, setsMode: 1, custom: { ...preset.rules } });
    expect(pills.length, preset.eventId).toBeGreaterThan(0);
    expect(pills.filter(p => !p.icon).map(p => p.label), preset.eventId).toEqual([]);
    expect(new Set(pills.map(p => p.icon!.id)).size, `${preset.eventId}: two rules never share a drawing`).toBe(pills.length);
  }
});
