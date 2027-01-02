import { describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { matchConfig, newGame, ruleInputs, toMainMenu } from '../../../src/game/session';
import { careerMatch, careerStartable, selectCareer } from '../../../src/game/career';
import { botEvent, selectWeeklyEvent } from '../../../src/game/weekly-event';
import { clearMatchVariant } from '../../../src/game/match-variant';
import { CAREER } from '../../../src/data/career';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { t } from '../../../src/i18n';
import { careerRuleInputs } from '../../../src/profile/career';
import { ruleChanges } from '../../../src/ui/components/rule-pills';
import { seededRng } from '../../../src/sim/rng';
import { stepMatch } from '../../../src/sim/match';
import { IDLE } from '../../../src/sim/input-frame';
import { weeklyEventAt } from '@wobble/shared/protocol';

// #1725: a career match is a normal `bot` match whose level, personality, rules, name and look come from the opponent's record.
function setup() {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  Object.assign(app.session, { mode: 'bot', level: 0, turbo: true, setsMode: 5, custom: { ...CUSTOM_DEFAULT, on: true, ball: 1.6 } });
  const deps = { rng, profileOf: () => null, openMenu: () => {}, generateBot: () => ({ name: 'Random Bot', skin: { id: 'bumps', parts: [] } }) };
  return { app, deps };
}
const regular = CAREER[1].opponents[0], boss = CAREER[3].opponents[4];
/** The wording port the app wires (#1823): the rule pills' labels. */
const ruleWords = (r: Parameters<typeof ruleChanges>[0]): string[] => ruleChanges(r).map(p => p.label);

describe('career match', () => {
  it('holds a boss match at its start positions through the countdown, then accepts held input (#1889)', () => {
    const { app, deps } = setup(), s = app.session;
    selectCareer(s, boss.id);
    newGame(app, deps);
    const cfg = matchConfig(app), before = structuredClone(s.match.blobs);
    const held = { ...IDLE, right: true, jump: true, jumpPressed: true };
    for (let tick = 0; tick < 180; tick++) stepMatch(s.match, cfg, [held, IDLE], s.record!.rng!);
    expect(s.match.blobs).toEqual(before);
    expect(s.match.phase).toBe('serve');
    expect(s.match.timer).toBe(45);
    stepMatch(s.match, cfg, [held, IDLE], s.record!.rng!);
    expect(s.match.blobs[0].x).toBeGreaterThan(200);
    expect(s.match.blobs[0].onGround).toBe(false);
  });
  it('a regular opponent plays one set by the default rules at its level and personality, under its name and look', () => {
    const { app, deps } = setup(), s = app.session;
    selectCareer(s, regular.id);
    expect(newGame(app, deps)).toBe(true);
    expect(s.mode).toBe('bot');
    expect(ruleInputs(s)).toEqual({ mode: 'bot', custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 });
    const cfg = matchConfig(app);
    expect([cfg.level, cfg.sets, cfg.targetScore, cfg.personality]).toEqual([regular.level, 1, 15, ['classic', regular.personality]]);
    expect(s.botIdentities[1]).toEqual({ name: t(regular.nameKey), skin: regular.skin });
    expect(s.botIdentities[1]!.skin).not.toBe(regular.skin);
    expect(cfg.names[1]).toBe(t(regular.nameKey));
    expect(s.hud.reason).toBe('');   // a regular opponent has no rule to name
  });
  it('a boss plays its longer match with its rules and names them at the start in the rule-pill words (#1823)', () => {
    const { app, deps } = setup(), s = app.session;
    selectCareer(s, boss.id);
    newGame(app, { ...deps, ruleWords });
    const cfg = matchConfig(app);
    expect([cfg.level, cfg.sets, cfg.targetScore, cfg.jumpK]).toEqual([boss.level, 3, 21, 1.25]);
    expect(s.hud.reason).toBe([t(boss.nameKey), ...ruleWords(careerRuleInputs(boss))].join(' · '));
    expect(s.hud.reason).toContain(t('menu.setup.to', { n: 21 }));
  });
  it('without a wording port (a headless host) the match start names no rule', () => {
    const { app, deps } = setup(), s = app.session;
    selectCareer(s, boss.id);
    newGame(app, deps);
    expect(s.hud.reason).toBe('');
  });
  it('the saved settings stay untouched and leaving the match ends the career context', () => {
    const { app, deps } = setup(), s = app.session, custom = s.custom;
    selectCareer(s, boss.id);
    newGame(app, deps);
    expect([s.level, s.turbo, s.setsMode, s.custom]).toEqual([0, true, 5, custom]);
    toMainMenu(app, deps);
    expect(s.matchVariant).toBeNull();
    expect(matchConfig(app).level).toBe(0);
  });
  it('a weekly event and an ordinary choice replace the career context', () => {
    const { app } = setup(), s = app.session;
    selectCareer(s, regular.id);
    selectWeeklyEvent(s, weeklyEventAt(1767571200000), 2);
    expect(careerMatch(s)).toBeNull();
    selectCareer(s, regular.id);
    expect(botEvent(s)).toBeNull();
    clearMatchVariant(s);
    expect(ruleInputs(s).custom.ball).toBe(1.6);
  });
  it('refuses an unknown opponent', () => {
    const { app } = setup();
    expect(() => selectCareer(app.session, 'nobody')).toThrow(RangeError);
    expect(app.session.matchVariant).toBeNull();
  });

  it('the start guard needs a profile, refuses in Purist and refuses a locked opponent (#1725 T3)', () => {
    const profile = { id: 'p1' } as never;
    const at = (step: number, purist = false) => ({ profile, stats: { p1: { careerStep: step } } as never, purist });
    const [first, second] = CAREER[0].opponents;
    expect(careerStartable(at(0), first.id)).toBe(true);
    expect(careerStartable(at(0), second.id)).toBe(false);
    expect(careerStartable(at(1), first.id)).toBe(true);
    expect(careerStartable(at(0, true), first.id)).toBe(false);
    expect(careerStartable({ profile: null, stats: {}, purist: false }, first.id)).toBe(false);
    expect(careerStartable(at(0), 'nobody')).toBe(false);
  });
});
