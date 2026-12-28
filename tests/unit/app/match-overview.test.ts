import { COLORS } from '../../../src/data/colors';
import { selectTeam } from '../../../src/game/team-match';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { selectWeeklyEvent } from '../../../src/game/weekly-event';
import { createFxState } from '../../../src/fx/state';
import { expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { matchOverview, matchScoreOf } from '../../../src/app/match-overview';
import { startRun, nextMatch } from '../../../src/tournament/run';

const fixture = () => createAppState({ createFxState, rng: seededRng(1) });
it.each([0, 1, 2])('shows actual identities and difficulty %i only for bots', level => {
  const app = fixture(), s = app.session;
  s.mode = 'bot'; s.level = level; s.playerNames = ['Human', 'Draft'];
  s.botIdentities[1] = { name: 'Actual Robot', skin: { id: 'bumps', parts: [] } };
  s.personality = ['wall', 'lobber'];   // #1815: the started match plays a personality, but no screen is told it
  expect(matchOverview(app).participants).toEqual([
    { name: 'Human', color: s.match.blobs[0].color, difficulty: null, skin: s.skins[0] },
    { name: 'Actual Robot', color: s.match.blobs[1].color, difficulty: level, skin: s.skins[1] },
  ]);
  s.mode = 'bots';
  expect(matchOverview(app).participants.map(p => p.difficulty)).toEqual([level, level]);
  for (const p of matchOverview(app).participants) expect(p).not.toHaveProperty('personality');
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
  s.mode = 'online'; s.online.rules = { mode: 'online', setsMode: 1, turbo: false, custom: { ...s.custom, on: true, gravity: 0.7 } };
  expect(matchOverview(app).customRules?.gravity).toBe(0.7);
});

it.each([0, 1, 2])('shows event difficulty %i independently of the ordinary preference', level => {
  const app = fixture(), s = app.session;
  selectWeeklyEvent(s, weeklyEventAt(1767571200000), level);
  s.level = (level + 1) % 3;
  expect(matchOverview(app).participants.map(p => p.difficulty)).toEqual([null, level]);
});

// #2410: `matchScoreOf` picks the winner of every normally finished local match by its sets and shows a give-up's running set.
const scored = (sets: [number, number], setScores: [number, number][], score: [number, number]) => {
  const s = fixture().session;
  s.match.sets = sets; s.match.setScores = setScores; s.match.score = score;
  return s;
};
it.each([
  [[2, 1], 0], [[1, 2], 1], [[2, 0], 0], [[0, 2], 1], [[1, 0], 0], [[0, 1], 1],
] as const)('a finished local match with sets %j has the winner by sets: %i, and no give-up', (sets, winner) => {
  const s = scored([sets[0], sets[1]], [[15, 11]], [0, 0]);
  expect(matchScoreOf(s)).toMatchObject({ sets: [...sets], setScores: [[15, 11]], result: { givenUp: false, giver: null, winner } });
});
it('shows the finished sets only for a match that was played to the end', () => {
  expect(matchScoreOf(scored([2, 0], [[15, 3], [15, 9]], [15, 9])).setScores).toEqual([[15, 3], [15, 9]]);
});
it.each([
  [[0, 0], [0, 0], [], false], [[1, 0], [0, 0], [], true], [[0, 3], [0, 0], [], true], [[0, 0], [1, 0], [[15, 11]], true], [[0, 0], [0, 0], [[15, 11]], true],
] as const)('pointPlayed for score %j, sets %j, finished sets %j is %s', (score, sets, setScores, played) => {
  const s = scored([sets[0], sets[1]], setScores.map(p => [p[0], p[1]] as [number, number]), [score[0], score[1]]);
  const app = fixture(); app.session.match.score = [score[0], score[1]]; app.session.match.sets = [sets[0], sets[1]]; app.session.match.setScores = setScores.map(p => [p[0], p[1]] as [number, number]);
  expect(matchOverview(app).pointPlayed).toBe(played);
  expect(s).toBeDefined();
});
it('a give-up adds the running set after the finished sets and names no winner for two players', () => {
  const s = scored([1, 0], [[15, 11]], [6, 9]);
  s.giveUp = { giver: null };
  expect(matchScoreOf(s)).toMatchObject({ setScores: [[15, 11], [6, 9]], result: { givenUp: true, giver: null, winner: null } });
});
it.each([[0, 1], [1, 0]] as const)('a give-up by seat %i makes seat %i the winner', (giver, winner) => {
  const s = scored([1, 0], [[15, 11]], [6, 9]);
  s.giveUp = { giver };
  expect(matchScoreOf(s).result).toEqual({ givenUp: true, giver, winner });
});
it('a give-up during a set break shows no extra running set', () => {
  const s = scored([1, 0], [[15, 11]], [15, 11]);
  s.giveUp = { giver: 0 };
  expect(matchScoreOf(s).setScores).toEqual([[15, 11]]);
});
it('carries what each side wears in the match, for the figures on the result board (#2809)', () => {
  const app = fixture(), s = app.session;
  s.mode = '2p';
  s.skins = [{ id: 'spiky', parts: ['crown'] }, { id: 'bumps', parts: [] }];
  expect(matchOverview(app).participants.map(p => p.skin)).toEqual([{ id: 'spiky', parts: ['crown'] }, { id: 'bumps', parts: [] }]);
});

it('shows the person of each side of a team match, not the bot beside them (#3000)', () => {
  const app = fixture(), s = app.session, look = (name: string, color: 'Blau' | 'Rot', part: string) => ({ name, color, skin: { id: 'default', parts: [part] } });
  selectTeam(s, [true, true, false, false], 1, { looks: [look('Bot', 'Rot', 'robothead'), look('Bot', 'Rot', 'robothead'), look('Mika', 'Blau', 'cap'), look('Kim', 'Blau', 'crown')] });
  expect(matchOverview(app).participants.map(p => [p.name, p.color, p.skin.parts[0], p.difficulty])).toEqual([['Bot + Mika', COLORS.Blau[0], 'cap', null], ['Bot + Kim', COLORS.Blau[0], 'crown', null]]);
  selectTeam(s, [false, true, true, true], 1, { looks: [look('Mika', 'Blau', 'cap'), look('Bot', 'Rot', 'robothead'), look('Bot', 'Rot', 'robothead'), look('Bot', 'Rot', 'robothead')] });
  expect(matchOverview(app).participants.map(p => p.skin.parts[0])).toEqual(['cap', 'robothead']);
});
