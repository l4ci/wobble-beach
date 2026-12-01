/** The pause overview, pills, HUD and weekly events show speed-up rally and jump power (#1697, #1698). */
import { describe, expect, it } from 'vitest';
import { eventRulePredicates, weeklyEventAt } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT, customDiffers, samePlayRules } from '../../../src/config/rules';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { setLang } from '../../../src/i18n';
import { decodeSettings, defaultSettings } from '../../../src/storage/settings-codec';
import { changedRuleRows } from '../../../src/ui/components/custom-rule-rows';
import { ruleChanges } from '../../../src/ui/components/rule-pills';
import { cfgFrom } from './helpers';

const custom = { ...CUSTOM_DEFAULT, on: true, speedup: true, jump: 1.25 };
const rules = (c: typeof custom) => ({ mode: 'bot' as const, turbo: false, setsMode: 1 as const, custom: c });

describe('speed-up rally and jump power on screen', () => {
  it('pause rows and pills show the changed rules', () => {
    setLang('en');
    expect(changedRuleRows(custom).map(r => `${r.label}: ${r.value}`)).toEqual(['Speed-up rally: On', 'Jump power: Moon jump']);
    expect(ruleChanges(rules(custom)).map(p => p.label)).toEqual(['Speed-up rally', 'Jump power ×1.25']);
    expect(ruleChanges(rules({ ...CUSTOM_DEFAULT, on: true }))).toEqual([]);
  });
  it('they make a house rule, and an older settings file loads with the default', () => {
    expect(customDiffers({ ...CUSTOM_DEFAULT, on: true, speedup: true })).toBe(true);
    expect(customDiffers({ ...CUSTOM_DEFAULT, on: true, jump: 0.75 })).toBe(true);
    const old = { on: true, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 };
    expect(decodeSettings(JSON.stringify({ custom: old }), defaultSettings()).custom).toMatchObject({ speedup: false, jump: 1 });
    expect(samePlayRules(rules({ ...old } as never), rules({ ...CUSTOM_DEFAULT, on: true }))).toBe(true);
    expect(samePlayRules(rules(custom), rules({ ...CUSTOM_DEFAULT, on: true }))).toBe(false);
  });
  it('they play only while Custom is on, and rules without the fields play as the default', () => {
    expect(cfgFrom(rules({ ...custom, on: false }))).toMatchObject({ speedUp: false, jumpK: 1 });
    expect(cfgFrom(rules({ ...CUSTOM_DEFAULT, on: true } as never))).toMatchObject({ speedUp: false, jumpK: 1 });
    expect(cfgFrom(rules(custom))).toMatchObject({ speedUp: true, jumpK: 1.25 });
    const older = { ...custom } as Partial<typeof custom>; delete older.speedup; delete older.jump;
    expect(cfgFrom(rules(older as never))).toMatchObject({ speedUp: false, jumpK: 1 });
  });
  it('a weekly event can set them', () => {
    const base = weeklyEventAt(1767571200000), event = { ...base, rules: { ...base.rules, speedup: true, jump: 0.75 as const } };
    expect(cfgFrom(eventRuleInputs(event, 'bot'))).toMatchObject({ speedUp: true, jumpK: 0.75 });
    expect(eventRulePredicates(event).map(p => p.property)).toEqual(expect.arrayContaining(['speedup', 'jump']));
  });
});
