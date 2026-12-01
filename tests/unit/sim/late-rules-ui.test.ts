/** The pause overview, pills and weekly events show golden point, time limit and catch-up (#1694 to #1696). */
import { describe, expect, it } from 'vitest';
import { eventRulePredicates, weeklyEventAt } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { setLang } from '../../../src/i18n';
import { changedRuleRows } from '../../../src/ui/components/custom-rule-rows';
import { ruleChanges } from '../../../src/ui/components/rule-pills';
import { noPrizeHint } from '../../../src/ui/screens/tournament-setup';
import { timeLeftText } from '../../../src/render/hud';
import { cfgFrom } from './helpers';

const custom = { ...CUSTOM_DEFAULT, on: true, golden: true, time: 90, catchup: true };

describe('golden point, time limit and catch-up on screen', () => {
  it('pause rows and pills show the changed rules, and points and lead as not used', () => {
    setLang('en');
    expect(changedRuleRows(custom).map(r => `${r.label}: ${r.value}`)).toEqual(['Points: Not used', 'Lead: Not used', 'Golden point: On', 'Time limit: 90 s', 'Catch-up: On']);
    expect(ruleChanges({ mode: 'bot', turbo: false, setsMode: 1, custom }).map(p => p.label)).toEqual(['Golden point', 'Time limit 90 s', 'Catch-up']);
    expect(noPrizeHint(custom)).toBe('No prize with golden point or time limit.');
  });
  it('a weekly event can set them', () => {
    const base = weeklyEventAt(1767571200000), event = { ...base, rules: { ...base.rules, golden: true, time: 60 as const, catchup: true } };
    expect(cfgFrom(eventRuleInputs(event, 'bot'))).toMatchObject({ targetScore: 1, timeLimit: 3600, catchUp: true });
    expect(eventRulePredicates(event).map(p => p.property)).toEqual(expect.arrayContaining(['golden', 'time', 'catchup']));
  });
  it('the HUD clock counts down in m:ss and ends', () => {
    expect([timeLeftText(5400, 0), timeLeftText(5400, 5399), timeLeftText(5400, 5400)]).toEqual(['1:30', '0:01', null]);
  });
});
