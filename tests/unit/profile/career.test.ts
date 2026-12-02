import { describe, expect, it } from 'vitest';
import { CAREER, CAREER_LENGTH } from '../../../src/data/career';
import { careerAdvance, careerRuleLines, careerState } from '../../../src/profile/career';
import { CUSTOM_DEFAULT, type CustomRules } from '../../../src/config/rules';
import { de } from '../../../src/i18n/lang/de';

const ladder = CAREER.flatMap(l => l.opponents);
const states = (step: number): string[] => careerState(step).leagues.flatMap(l => l.opponents.map(o => o.state));

describe('careerState', () => {
  it('a fresh career offers the first opponent and locks the rest', () => {
    const view = careerState(0);
    expect(view.leagues.map(l => l.opponents.length)).toEqual([5, 5, 5, 5]);
    expect(view.next?.id).toBe(ladder[0].id);
    expect(view.complete).toBe(false);
    expect(states(0)).toEqual(['next', ...Array(19).fill('locked')]);
  });
  it('marks the opponents before the step beaten and the one at the step next', () => {
    expect(states(6)).toEqual([...Array(6).fill('beaten'), 'next', ...Array(13).fill('locked')]);
    expect(careerState(6).next?.id).toBe(ladder[6].id);
  });
  it('after the last boss the career is complete and offers no opponent', () => {
    const view = careerState(CAREER_LENGTH);
    expect(view.complete).toBe(true);
    expect(view.next).toBeNull();
    expect(states(CAREER_LENGTH)).toEqual(Array(20).fill('beaten'));
  });
  it('reads a step outside the ladder as the nearest valid step', () => {
    expect(careerState(-4).step).toBe(0);
    expect(careerState(99).step).toBe(CAREER_LENGTH);
    expect(careerState(2.6).step).toBe(3);
    expect(careerState(Number.NaN).step).toBe(0);
  });
});

describe('careerAdvance', () => {
  it('a win over the next opponent advances by one and pays its first-win gold', () => {
    expect(careerAdvance(0, ladder[0].id, true)).toEqual({ ok: true, step: 1, gold: ladder[0].firstWinGold });
    expect(careerAdvance(4, ladder[4].id, true)).toEqual({ ok: true, step: 5, gold: ladder[4].firstWinGold });
  });
  it('pays once: a win over a beaten opponent pays no career gold and keeps the step', () => {
    const first = careerAdvance(0, ladder[0].id, true);
    expect(first.ok && careerAdvance(first.step, ladder[0].id, true)).toEqual({ ok: true, step: 1, gold: 0 });
  });
  it('refuses a locked opponent, won or lost', () => {
    expect(careerAdvance(0, ladder[1].id, true)).toEqual({ ok: false, reason: 'locked' });
    expect(careerAdvance(0, ladder[19].id, false)).toEqual({ ok: false, reason: 'locked' });
  });
  it('refuses an unknown opponent', () => {
    expect(careerAdvance(3, 'nobody', true)).toEqual({ ok: false, reason: 'unknown' });
  });
  it('a loss changes nothing and the opponent stays next', () => {
    expect(careerAdvance(2, ladder[2].id, false)).toEqual({ ok: true, step: 2, gold: 0 });
    expect(careerState(2).next?.id).toBe(ladder[2].id);
  });
  it('the step after the last boss stays at twenty', () => {
    const last = ladder[CAREER_LENGTH - 1];
    expect(careerAdvance(CAREER_LENGTH - 1, last.id, true)).toEqual({ ok: true, step: CAREER_LENGTH, gold: last.firstWinGold });
    expect(careerAdvance(CAREER_LENGTH, last.id, true)).toEqual({ ok: true, step: CAREER_LENGTH, gold: 0 });
  });
  it('a boss win pays the larger league amount', () => {
    const boss = CAREER[0].opponents[4];
    expect(boss.boss).toBe(true);
    const r = careerAdvance(4, boss.id, true);
    expect(r.ok && r.gold).toBeGreaterThan(CAREER[0].opponents[0].firstWinGold);
  });
});

describe('careerRuleLines', () => {
  it('a regular opponent names no rule', () => {
    for (const o of ladder.filter(x => !x.boss)) expect(careerRuleLines(o), o.id).toEqual([]);
  });
  it('names every non-default rule of every boss with an existing text', () => {
    for (const b of ladder.filter(x => x.boss)) {
      const changed = (Object.keys(CUSTOM_DEFAULT) as (keyof CustomRules)[]).filter(k => k !== 'on' && b.rules[k] !== CUSTOM_DEFAULT[k]);
      const lines = careerRuleLines(b);
      expect(lines.length, b.id).toBe(changed.length);
      for (const l of lines) expect(de[l.key], `${b.id} ${l.key}`).toBeTruthy();
    }
    expect(careerRuleLines(CAREER[3].opponents[4])).toEqual([
      { key: 'screens.career.rule.sets', params: { n: 3 } }, { key: 'screens.career.rule.points', params: { n: 21 } },
      { key: 'screens.career.rule.speed', params: { value: 1.25 } }, { key: 'screens.career.rule.jump', params: { value: 1.25 } },
    ]);
  });
});
