import type { ReplayDoc } from '../../../src/storage/replay-codec';
import { describe, expect, it, vi } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { gameOver, matchConfig, newGame, onMatchRestarted, ruleInputs, toMainMenu } from '../../../src/game/session';
import { botEvent, selectWeeklyEvent } from '../../../src/game/weekly-event';
import { clearMatchVariant } from '../../../src/game/match-variant';
import { seededRng } from '../../../src/sim/rng';
import { stepMatch } from '../../../src/sim/match';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { decodeReplay } from '../../../src/storage/replay-codec';

const events = Array.from({ length: 6 }, (_, i) => weeklyEventAt(1767571200000 + i * 604800000));
const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
function setup() {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  app.session.mode = 'bot'; app.session.turbo = true; app.session.setsMode = 5;
  app.session.custom = { on: true, speed: 1.5, sets: 3, points: 21, deuce: false, gravity: 1.4, ball: 0.7, touches: 2, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
  return { app, rng };
}

it('uses captured weekly event rules in bot mode without changing saved Custom settings', () => {
  const { app } = setup(), session = app.session;
  const event = events[0];
  session.matchVariant = { kind: 'event', event, level: 2 };
  expect(ruleInputs(session)).toEqual({ mode: 'bot', custom: event.rules, turbo: false, setsMode: 1 });
});

describe('weekly bot event lifecycle', () => {
  it('starts without an event and captures canonical immutable rules at every difficulty', () => {
    for (const level of [0, 1, 2]) {
      const { app } = setup(), session = app.session, original = session.custom;
      expect(botEvent(session)).toBeNull();
      const event = events[0];
      // Metadata/rules supplied by a caller cannot replace the scheduled preset.
      selectWeeklyEvent(session, { ...event, startsAt: 0, rules: { ...event.rules, ball: 1 } }, level);
      expect(botEvent(session)).toEqual(event);
      expect(Object.isFrozen(botEvent(session))).toBe(true);
      expect(Object.isFrozen(botEvent(session)?.rules)).toBe(true);
      expect(matchConfig(app).level).toBe(level);
      expect(session.mode).toBe('bot'); expect(session.level).toBe(1);
      expect(session.custom).toBe(original);
      expect([session.turbo, session.setsMode]).toEqual([true, 5]);
    }
  });

  it('retains the selected difficulty on automatic restart, replaces it on reselect and clears to the latest ordinary choice', () => {
    const { app, rng } = setup(), session = app.session;
    session.level = 0;
    const deps = { rng, profileOf: () => null };
    selectWeeklyEvent(session, events[0], 2);
    newGame(app, deps);
    expect(matchConfig(app).level).toBe(2);
    onMatchRestarted(app, deps);
    expect(matchConfig(app).level).toBe(2);
    selectWeeklyEvent(session, events[1], 1);
    newGame(app, deps);
    expect(matchConfig(app).level).toBe(1);
    session.level = 2;
    clearMatchVariant(session);
    expect(matchConfig(app).level).toBe(2);
    expect(session.level).toBe(2);
  });

  it('rejects invalid bot levels and identities without changing the session', () => {
    const { app } = setup(), session = app.session;
    for (const level of [-1, 3, 0.5, NaN, Infinity]) {
      expect(() => selectWeeklyEvent(session, events[0], level)).toThrow(RangeError);
      expect(botEvent(session)).toBeNull();
    }
    const invalid = { ...events[0] };
    Object.assign(invalid, { eventId: 'unknown' });
    expect(() => selectWeeklyEvent(session, invalid, 1)).toThrow('Invalid weekly event identity');
    expect(botEvent(session)).toBeNull();
  });

  it('keeps online precedence and ignores a captured bot event in other modes', () => {
    const { app } = setup(), session = app.session;
    selectWeeklyEvent(session, events[0], 2);
    session.mode = 'online';
    expect(ruleInputs(session)).toBe(session.online.rules);
    for (const mode of ['2p', 'bots', 'tournament'] as const) {
      session.mode = mode;
      expect(ruleInputs(session)).toEqual({ mode, custom: mode === 'tournament' ? session.tour.rules : session.custom, turbo: true, setsMode: 5 });
      expect(matchConfig(app).level).toBe(1);
    }
  });

  it('clears the transient event explicitly and on exit, restoring saved Custom rules', () => {
    const { app, rng } = setup(), session = app.session;
    const original = structuredClone(session.custom);
    selectWeeklyEvent(session, events[0], 1);
    clearMatchVariant(session);
    expect(botEvent(session)).toBeNull();
    expect(ruleInputs(session)).toEqual({ mode: 'bot', custom: original, turbo: true, setsMode: 5 });
    selectWeeklyEvent(session, events[0], 1);
    newGame(app, { rng, profileOf: () => null });
    const openMenu = vi.fn();
    toMainMenu(app, { rng, openMenu });
    expect(botEvent(session)).toBeNull();
    expect(session.custom).toEqual(original);
    expect([session.turbo, session.setsMode]).toEqual([true, 5]);
    expect(session.match.phase).toBe('menu'); expect(openMenu).toHaveBeenCalledWith('start');
  });

  it('uses the existing bot result/streak path without changing event rules', () => {
    const { app } = setup(), session = app.session;
    selectWeeklyEvent(session, events[0], 2);
    session.level = 0;
    session.streaks[0] = { cur: 7, best: 8 };
    session.streaks[2] = { cur: 1, best: 1 };
    const recordProfileGame = vi.fn(), saveStreak = vi.fn();
    gameOver(app, 0, session.match.stats, {
      burstConfetti: vi.fn(), buzz: vi.fn(), tourRecord: vi.fn(), recordProfileGame, saveStreak,
    });
    expect(recordProfileGame).toHaveBeenCalledExactlyOnceWith(0, session.match.stats);
    expect(saveStreak).toHaveBeenCalledExactlyOnceWith(2, { cur: 2, best: 2 });
    expect(session.streaks[0]).toEqual({ cur: 7, best: 8 });
    expect(session.mode).toBe('bot'); expect(botEvent(session)).toEqual(events[0]);
  });
});

for (const event of events) it(`replays ${event.eventId} physics from effective rules and preserves saved settings`, () => {
  const { app, rng } = setup(), session = app.session;
  session.level = 2;
  const saved = structuredClone({ level: session.level, custom: session.custom, turbo: session.turbo, setsMode: session.setsMode });
  selectWeeklyEvent(session, event, 1);
  expect(newGame(app, { rng, profileOf: () => null, replay: {
    meta: () => ({ id: 'event-replay', createdAt: 0, build: 'test' }), save: () => {},
  } })).toBe(true);
  const record = session.record!, matchRng = record.rng;
  if (!matchRng) throw new Error('Missing seeded event recorder');
  const cfg = matchConfig(app);
  expect(cfg).toMatchObject({ mode: 'bot', level: 1, targetScore: 15, sets: 1, deuce: true, gravityK: event.rules.gravity });
  for (let i = 0; i < 150_000 && session.match.phase !== 'over'; i++) {
    const emitted = stepMatch(session.match, cfg, [idle, idle], matchRng);
    record.feed([idle, idle], emitted, session.match);
  }
  expect(session.match.phase).toBe('over');
  let doc!: ReplayDoc;
  record.finish(session.match, undefined, d => { doc = d; });
  expect(doc.rules.custom).toEqual(event.rules);
  expect(doc.rules).toMatchObject({ mode: 'bot', level: 1, turbo: false, setsMode: 1 });
  expect(checksumMatch(replayMatch(decodeReplay(doc)))).toBe(checksumMatch(session.match));
  expect({ level: session.level, custom: session.custom, turbo: session.turbo, setsMode: session.setsMode }).toEqual(saved);
});
