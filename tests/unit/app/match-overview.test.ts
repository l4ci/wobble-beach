import { weeklyEventAt } from '@wobble/shared/protocol';
import { selectWeeklyEvent } from '../../../src/game/weekly-event';
import { createFxState } from '../../../src/fx/state';
import { expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { matchOverview } from '../../../src/app/match-overview';
import { startRun, nextMatch } from '../../../src/tournament/run';

const fixture = () => createAppState({ createFxState, rng: seededRng(1) });
it.each([0, 1, 2])('shows actual identities and difficulty %i only for bots', level => {
  const app = fixture(), s = app.session;
  s.mode = 'bot'; s.level = level; s.playerNames = ['Human', 'Draft'];
  s.botIdentities[1] = { name: 'Actual Robot', skin: { id: 'bumps', parts: [] } };
  s.personality = ['wall', 'lobber'];   // #1724: the concrete pair the started match plays, for bot sides only
  expect(matchOverview(app).participants).toEqual([
    { name: 'Human', color: s.match.blobs[0].color, difficulty: null, personality: null },
    { name: 'Actual Robot', color: s.match.blobs[1].color, difficulty: level, personality: 'lobber' },
  ]);
  s.mode = 'bots';
  expect(matchOverview(app).participants.map(p => p.difficulty)).toEqual([level, level]);
  expect(matchOverview(app).participants.map(p => p.personality)).toEqual(['wall', 'lobber']);
  s.mode = '2p';
  expect(matchOverview(app).participants.map(p => p.difficulty)).toEqual([null, null]);
});
it.each([0, 1] as const)('online side %i ignores contrary local drafts', side => {
  const app = fixture(), s = app.session;
  s.mode = 'online'; s.online.side = side; s.setsMode = 1; s.turbo = false;
  s.online.cosmetics[0].name = 'Host'; s.online.cosmetics[1].name = 'Guest';
  s.online.rules = { mode: 'online', setsMode: 3, turbo: true, custom: { ...s.custom, on: true, sets: 5, speed: 1.5 } };
  expect(matchOverview(app)).toMatchObject({ maxSets: 5, speedFactor: 1.5, custom: true,
    participants: [{ name: 'Host', difficulty: null }, { name: 'Guest', difficulty: null }] });
});
it('uses tournament current pairing and effective regular rules', () => {
  const app = fixture(), s = app.session;
  s.mode = 'tournament'; s.setsMode = 5; s.turbo = true;
  s.custom = { ...s.custom, on: true, sets: 1, speed: 0.75 };
  s.tour.players = ['Anna', 'Ben', 'Cleo'].map(name => ({ name, color: 'Blau', device: 'wasd', profileId: null, stats: { games: 0, wins: 0, points: 0, touches: 0, smashes: 0, faults: 0 } }));
  startRun(s.tour, seededRng(2)); nextMatch(s.tour);
  s.playerNames = ['Wrong', 'Draft'];
  expect(matchOverview(app)).toMatchObject({ maxSets: 5, speedFactor: 1.25, custom: false,
    participants: [{ name: s.tour.cur!.a.name, difficulty: null }, { name: s.tour.cur!.b.name, difficulty: null }] });
});
it('keeps Custom at 1.25 distinct from regular Turbo', () => {
  const app = fixture(), s = app.session;
  s.mode = '2p'; s.custom = { ...s.custom, on: true, sets: 3, speed: 1.25 };
  expect(matchOverview(app)).toMatchObject({ maxSets: 3, speedFactor: 1.25, custom: true });
});
it('shows the Custom rules and the bot difficulty in a local Custom bot match', () => {
  const app = fixture(), s = app.session;
  s.mode = 'bot'; s.level = 2; s.playerNames = ['Human', 'Draft']; s.turbo = true; s.setsMode = 1;
  s.botIdentities[1] = { name: 'Actual Robot', skin: { id: 'bumps', parts: [] } };
  s.custom = { ...s.custom, on: true, sets: 5, speed: 0.75 };
  expect(matchOverview(app)).toMatchObject({ maxSets: 5, speedFactor: 0.75, custom: true,
    participants: [{ name: 'Human', difficulty: null }, { name: 'Actual Robot', difficulty: 2 }] });
});
it('exposes the effective custom rules only while custom applies', () => {
  const app = fixture(), s = app.session;
  s.mode = '2p'; s.custom = { ...s.custom, on: true, points: 21, touches: 2 };
  expect(matchOverview(app).customRules).toEqual(s.custom);
  s.custom = { ...s.custom, on: false };
  expect(matchOverview(app).customRules).toBeNull();
  s.mode = 'online'; s.online.rules = { mode: 'online', setsMode: 1, turbo: false, custom: { ...s.custom, on: true, gravity: 0.55 } };
  expect(matchOverview(app).customRules?.gravity).toBe(0.55);
});

it.each([0, 1, 2])('shows event difficulty %i independently of the ordinary preference', level => {
  const app = fixture(), s = app.session;
  selectWeeklyEvent(s, weeklyEventAt(1767571200000), level);
  s.level = (level + 1) % 3;
  expect(matchOverview(app).participants.map(p => p.difficulty)).toEqual([null, level]);
});
