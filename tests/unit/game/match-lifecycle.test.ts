import { describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { beginMatch, endMatch, freshMatchFields, type MatchFields } from '../../../src/game/match-lifecycle';
import { onlineMatch } from '../../../src/game/online-match';
import { adoptOpenMatch, rebuildMatch, snapshotOpenMatch } from '../../../src/game/open-match';
import { newGame } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { Cosmetics } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import { fakeLink } from '../net/fake-channel';

const KEYS = Object.keys(freshMatchFields()) as (keyof MatchFields)[];
const LEFTOVER = 'left by the last match';
const dirty = (app: AppState) => { for (const key of KEYS) Object.assign(app.session, { [key]: LEFTOVER }); };
const leftovers = (app: AppState) => KEYS.filter(key => (app.session[key] as unknown) === LEFTOVER);
const newApp = () => createAppState({ createFxState, rng: seededRng(1) });
const local = (app: AppState) => newGame(app, { rng: seededRng(2), profileOf: () => null, replay: { meta: () => ({ id: 'r', createdAt: 0, build: 'b' }), save: () => {} } });

const cosmetics = (name: string): Cosmetics => ({ name, color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });

const STARTS: Record<string, (app: AppState) => void | Promise<void>> = {
  local: app => { dirty(app); local(app); },
  online: app => {
    dirty(app);
    onlineMatch(app).start({
      result: { rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } }, seed: 7, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cosmetics('A'), cosmetics('B')] },
      side: 0, channel: fakeLink({ seed: 1 }).ends[0], build: 'b',
    });
  },
  continued: async app => {
    const stored = newApp();
    local(stored);
    const open = snapshotOpenMatch(stored)!, rebuilt = (await rebuildMatch(open.replay, async () => {}))!;
    dirty(app);
    adoptOpenMatch(app, { profileOf: () => null, records: true, openMenu: () => {} }, open.replay, rebuilt, open.variant, open);
  },
};

describe('the start and the end of a match', () => {
  for (const [name, start] of Object.entries(STARTS)) {
    it(`a ${name} match leaves no per-match field of the last one`, async () => {
      const app = newApp();
      await start(app);
      expect(leftovers(app)).toEqual([]);
      expect(app.session.matchIdentity).toBe(1);
    });
  }

  it('gives each match new objects to write into', () => {
    const app = newApp();
    beginMatch(app.session);
    const seen = app.session.inputSeen;
    seen[0] = true;
    beginMatch(app.session);
    expect([app.session.inputSeen, seen]).toEqual([[false, false], [true, false]]);
  });

  it('takes off the court what a left match would still act with, and keeps what the menus show', () => {
    const app = newApp();
    dirty(app);
    endMatch(app.session);
    expect(KEYS.filter(k => !leftovers(app).includes(k)).sort()).toEqual(
      ['arena', 'daytime', 'giveUp', 'record', 'resume', 'resumedRules', 'resumedSeasons', 'setDaytimes']);
  });
});
