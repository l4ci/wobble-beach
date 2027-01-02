import { beforeAll, expect, it } from 'vitest';
import { COLORS } from '../../../src/data/colors';
import { createFxState } from '../../../src/fx/state';
import { ReplayPlayer } from '../../../src/game/replay-player';
import { newGame, tickGame } from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { selectTeam } from '../../../src/game/team-match';
import type { TeamLooks } from '../../../src/profile/team-look';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { seededRng } from '../../../src/sim/rng';
import { TEAM } from '../../../src/sim/team';
import { installTeam } from '../../../src/sim/tower-port';
import type { InputFrame } from '../../../src/sim/types';
import { validateReplayDoc, type ReplayDoc } from '../../../src/storage/replay-codec';
import { replayMenu } from '../../../src/ui/screens/replays';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const skin = (part: string) => ({ id: 'default', parts: [part] });
const LOOKS: TeamLooks = [
  { name: 'Bot', color: 'Mint', skin: skin('robothead') }, { name: 'Bot', color: 'Rot', skin: skin('robothead') },
  { name: 'Mika', color: 'Blau', skin: skin('cap') }, { name: 'Player 2', color: 'Gelb', skin: skin('crown') },
];
beforeAll(() => { installMoves(MOVES); installTeam(TEAM); });

/** Bots play the match; every start after the first is a rematch, with four wobbles on the court already. */
function record(starts: number): ReplayDoc {
  const rng = seededRng(1), app = createAppState({ createFxState, rng }), s = app.session;
  const deps = { rng, profileOf: () => null, openMenu() {}, closeMenu() {}, flashControlHint() {}, showTournamentUi() {}, updateDecor() {}, controls: () => [IDLE, IDLE, IDLE, IDLE],
    sinks: new Proxy({ hud: s.hud, faces: [...s.faces, ...s.mateFaces] } as Record<string | symbol, unknown>, { get: (o, k) => k in o ? o[k] : k === 'mode' ? () => s.mode : k === 'nameOf' ? () => 'x' : () => 0 }),
    replay: { meta: () => ({ id: 'r', createdAt: 1, build: 'test' }), save: () => true } } as unknown as Parameters<typeof newGame>[1] & Parameters<typeof tickGame>[1];
  selectTeam(s, [true, true, true, true], 1, { looks: LOOKS });
  for (let i = 0; i < starts; i++) expect(newGame(app, deps)).toBe(true);
  for (let t = 0; t < 1200; t++) tickGame(app, deps);
  return s.record!.snapshot(s.match, s.match.phase)!;
}

it.each([1, 2])('keeps the looks of all four players in the replay, start %i (#3000)', starts => {
  const doc = record(starts);
  expect(doc.colors).toEqual([COLORS.Mint.slice(0, 2), COLORS.Rot.slice(0, 2)]);
  expect(doc.mates?.map(m => [m.color, m.skin.parts])).toEqual([[COLORS.Blau.slice(0, 2), ['cap']], [COLORS.Gelb.slice(0, 2), ['crown']]]);
  expect(doc.names).toEqual(['Bot + Mika', 'Bot + Player 2']);
});

it('refuses broken looks of the teammates, and looks in a replay of two', () => {
  const doc = record(1), { mates, ...bare } = doc;
  expect(validateReplayDoc(doc)).toBe(true);
  expect(validateReplayDoc(bare)).toBe(true);
  for (const bad of [[], [mates![0]], [{ ...mates![0], color: 'red' }, mates![1]], [mates![0], { color: ['a', 'b'] }]]) expect(validateReplayDoc({ ...doc, mates: bad })).toBe(false);
  const { team: _team, ...rules } = doc.rules;
  expect(validateReplayDoc({ ...doc, version: 1, rules, length: 0, body: '', marks: [] })).toBe(false);
});

it('plays a team replay with four coloured wobbles and four faces', async () => {
  const player = new ReplayPlayer(), doc = record(1);
  await player.load(doc);
  const mates = () => player.match.blobs.slice(2).map(b => b.color);
  expect(mates()).toEqual([COLORS.Blau[0], COLORS.Gelb[0]]);
  expect(player.faces).toHaveLength(4);
  player.seek(700);
  expect(mates()).toEqual([COLORS.Blau[0], COLORS.Gelb[0]]);
});

it('offers no share button on a team replay, which stays on the device', () => {
  const doc = record(1), { team: _team, ...rules } = doc.rules, two = { ...doc, id: 'two', rules } as ReplayDoc;
  const ids = (d: ReplayDoc): string[] => replayMenu(d, () => {}, () => {}).map(e => e.id);
  expect(ids(doc)).toEqual(['delete']);
  expect(ids(two)).toEqual(['share', 'delete']);
});
