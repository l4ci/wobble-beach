import { describe, expect, it } from 'vitest';
import { CAREER, CAREER_LENGTH, CAREER_OPPONENTS, careerOpponent } from '../../../src/data/career';
import { ITEMS, normSkinRef } from '../../../src/data/items';
import { BOT_PERSONALITIES } from '../../../src/config/bot-personality';
import { DIFF } from '../../../src/config/difficulty';
import { CUSTOM_CHOICES, CUSTOM_DEFAULT, customDiffers, endsSetsEarly, type CustomRules } from '../../../src/config/rules';
import { da } from '../../../src/i18n/lang/da';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import { es } from '../../../src/i18n/lang/es';
import { fr } from '../../../src/i18n/lang/fr';
import { it as itLang } from '../../../src/i18n/lang/it';
import { pl } from '../../../src/i18n/lang/pl';
import { tr } from '../../../src/i18n/lang/tr';

const ITEM = new Map(ITEMS.map(i => [i.id, i]));
const RULE_KEYS = Object.keys(CUSTOM_DEFAULT) as (keyof CustomRules)[];
const bosses = CAREER_OPPONENTS.filter(o => o.boss);

describe('career table', () => {
  it('has four leagues of five: four regular opponents, then one boss', () => {
    expect(CAREER.map(l => l.opponents.map(o => o.boss))).toEqual(Array(4).fill([false, false, false, false, true]));
    expect(CAREER_LENGTH).toBe(20);
  });
  it('ids are unique and every name key is `career.opponent.<id>`', () => {
    expect(new Set(CAREER_OPPONENTS.map(o => o.id)).size).toBe(CAREER_LENGTH);
    expect(new Set(CAREER.map(l => l.id)).size).toBe(CAREER.length);
    for (const o of CAREER_OPPONENTS) {
      expect(o.nameKey).toBe(`career.opponent.${o.id}`);
      expect(careerOpponent(o.id)).toBe(o);
    }
    expect(careerOpponent('nobody')).toBeUndefined();
  });
  it('every name exists in the eight languages', () => {
    for (const [lang, table] of Object.entries({ da, de, en, es, fr, it: itLang, pl, tr }))
      for (const o of CAREER_OPPONENTS) expect((table as Record<string, unknown>)[o.nameKey], `${lang} ${o.id}`).toMatch(/\S/);
  });
  it('every skin part exists in the catalogue, all year round, and the skin is already canonical', () => {
    for (const o of CAREER_OPPONENTS) {
      expect(ITEM.get(o.skin.id)?.slot, o.id).toBe('headShape');
      for (const part of o.skin.parts) {
        const item = ITEM.get(part);
        expect(item, `${o.id} ${part}`).toBeDefined();
        expect(item!.season, `${o.id} ${part}`).toBeUndefined();
      }
      const slots = o.skin.parts.map(p => ITEM.get(p)!.slot);
      expect(new Set(slots).size, o.id).toBe(slots.length);
      expect(normSkinRef(o.skin), o.id).toEqual(o.skin);
    }
  });
  it('every personality and level exists', () => {
    for (const o of CAREER_OPPONENTS) {
      expect(Object.keys(BOT_PERSONALITIES), o.id).toContain(o.personality);
      expect(Number.isInteger(o.level) && o.level >= 0 && o.level < DIFF.length, o.id).toBe(true);
    }
  });
  it('every opponent\'s rules are members of CUSTOM_CHOICES', () => {
    for (const o of CAREER_OPPONENTS) {
      expect(Object.keys(o.rules).sort(), o.id).toEqual([...RULE_KEYS].sort());
      for (const k of RULE_KEYS) if (k !== 'on') expect(CUSTOM_CHOICES[k] as readonly unknown[], `${o.id} ${k}`).toContain(o.rules[k]);
    }
  });
  it('regular opponents play one set by the default rules with custom mode off', () => {
    for (const o of CAREER_OPPONENTS.filter(x => !x.boss)) expect(o.rules, o.id).toEqual(CUSTOM_DEFAULT);
  });
  it('difficulty never falls along the ladder', () => {
    CAREER_OPPONENTS.forEach((o, i) => { if (i) expect(o.level, o.id).toBeGreaterThanOrEqual(CAREER_OPPONENTS[i - 1].level); });
  });
  it('every boss plays a longer match with at least one other non-default rule, never golden point or a time limit, at a level not below the opponent before it', () => {
    for (const b of bosses) {
      const i = CAREER_OPPONENTS.indexOf(b);
      expect(b.rules.on, b.id).toBe(true);
      expect(customDiffers(b.rules), b.id).toBe(true);
      expect(b.rules.sets, b.id).toBeGreaterThan(1);
      expect(RULE_KEYS.some(k => k !== 'on' && k !== 'sets' && k !== 'points' && b.rules[k] !== CUSTOM_DEFAULT[k]), b.id).toBe(true);
      expect(endsSetsEarly(b.rules), b.id).toBe(false);
      expect(b.rules.golden || b.rules.time, b.id).toBeFalsy();
      expect(b.level, b.id).toBeGreaterThanOrEqual(CAREER_OPPONENTS[i - 1].level);
    }
    // The first boss is above every opponent of its league.
    expect(bosses[0].level).toBeGreaterThan(CAREER[0].opponents[3].level);
  });
  it('boss rules follow D3', () => {
    const diff = (r: CustomRules) => Object.fromEntries(RULE_KEYS.filter(k => k !== 'on' && r[k] !== CUSTOM_DEFAULT[k]).map(k => [k, r[k]]));
    expect(bosses.map(b => diff(b.rules))).toEqual([
      { sets: 3, net: 1.3 },
      { sets: 3, catchup: true },
      { sets: 3, speedup: true },
      { sets: 3, points: 21, speed: 1.25, jump: 1.25 },
    ]);
  });
  it('first-win gold follows D2: 40/60/80/100 per regular opponent, 150/200/250/400 per boss, 2 120 in total', () => {
    expect(CAREER.map(l => l.opponents.map(o => o.firstWinGold))).toEqual([
      [40, 40, 40, 40, 150], [60, 60, 60, 60, 200], [80, 80, 80, 80, 250], [100, 100, 100, 100, 400],
    ]);
    expect(CAREER_OPPONENTS.reduce((n, o) => n + o.firstWinGold, 0)).toBe(2120);
  });
});
