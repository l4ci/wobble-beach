import { describe, expect, it } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { prepareBotIdentities, ruleInputs } from '../../../src/game/session';
import { startPersonality } from '../../../src/game/match-rules';
import { selectCareer } from '../../../src/game/career';
import { effectiveBotLevel, selectWeeklyEvent } from '../../../src/game/weekly-event';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { CAREER } from '../../../src/data/career';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { careerRuleInputs } from '../../../src/profile/career';
import { startSnapshot } from '../../../src/app/local-tickets';
import { seededRng } from '../../../src/sim/rng';
import { t } from '../../../src/i18n';

// #1824: a local bot match plays at most one variant (a weekly event or a career opponent), held in one session field.
function session() {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  Object.assign(app.session, { mode: 'bot', level: 0, turbo: true, setsMode: 5, custom: { ...CUSTOM_DEFAULT, on: true, ball: 1.6 } });
  return app;
}
const event = weeklyEventAt(1767571200000), opponent = CAREER[1].opponents[0];
const draw = ['wall', 'sprinter'] as const;
const generate = () => ({ name: 'Random Bot', skin: { id: 'bumps', parts: [] } });
const ticket = (app: ReturnType<typeof session>) => startSnapshot(app.session, () => 'p1', () => true).req;

describe('match variant: one field', () => {
  it('holds at most one variant: selecting one replaces the other', () => {
    const s = session().session;
    expect(s.matchVariant).toBeNull();
    selectCareer(s, opponent.id);
    expect(s.matchVariant).toEqual({ kind: 'career', opponent: opponent.id });
    selectWeeklyEvent(s, event, 2);
    expect(s.matchVariant).toEqual({ kind: 'event', event, level: 2 });
    selectCareer(s, opponent.id);
    expect(s.matchVariant).toEqual({ kind: 'career', opponent: opponent.id });
  });

  it('no variant: the saved settings, a drawn personality, a generated bot and a plain ticket', () => {
    const app = session(), s = app.session;
    s.matchVariant = null;
    expect(ruleInputs(s)).toEqual({ mode: 'bot', custom: s.custom, turbo: true, setsMode: 5 });
    expect(effectiveBotLevel(s)).toBe(0);
    expect(startPersonality(s, draw)).toEqual(['classic', 'sprinter']);
    prepareBotIdentities(app, generate);
    expect(s.botIdentities[1]?.name).toBe('Random Bot');
    const req = ticket(app);
    expect(req && ('event' in req || 'career' in req)).toBe(false);
  });

  it('weekly event: the event rules and level, Classic, and a ticket naming the event', () => {
    const app = session(), s = app.session;
    s.matchVariant = { kind: 'event', event, level: 2 };
    expect(ruleInputs(s)).toEqual(eventRuleInputs(event, 'bot'));
    expect(effectiveBotLevel(s)).toBe(2);
    expect(startPersonality(s, draw)).toEqual(['classic', 'classic']);
    const req = ticket(app);
    expect(req).toMatchObject({ level: 2, event: { kind: event.kind, catalogVersion: event.catalogVersion, weekId: event.weekId, eventId: event.eventId } });
    expect(req && 'career' in req).toBe(false);
  });

  it('career: the opponent rules, level, personality, name and a ticket naming the opponent', () => {
    const app = session(), s = app.session;
    s.matchVariant = { kind: 'career', opponent: opponent.id };
    expect(ruleInputs(s)).toEqual(careerRuleInputs(opponent));
    expect(effectiveBotLevel(s)).toBe(opponent.level);
    expect(startPersonality(s, draw)).toEqual(['classic', opponent.personality]);
    prepareBotIdentities(app, generate);
    expect(s.botIdentities[1]?.name).toBe(t(opponent.nameKey));
    const req = ticket(app);
    expect(req).toMatchObject({ level: opponent.level, career: opponent.id });
    expect(req && 'event' in req).toBe(false);
  });

  it('a variant applies only to a bot match', () => {
    const s = session().session;
    s.mode = '2p';
    for (const v of [{ kind: 'event', event, level: 2 }, { kind: 'career', opponent: opponent.id }] as const) {
      s.matchVariant = v;
      expect(ruleInputs(s)).toEqual({ mode: '2p', custom: s.custom, turbo: true, setsMode: 5 });
      expect(effectiveBotLevel(s)).toBe(0);
    }
  });
});
