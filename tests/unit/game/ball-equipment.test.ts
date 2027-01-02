import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { newGame, matchConfig } from '../../../src/game/session';
import { DEFAULT_BALL, type BallId } from '../../../src/data/balls';
import { seededRng } from '../../../src/sim/rng';
import { checksumMatch } from '../../../src/sim/checksum';
import { stepMatch } from '../../../src/sim/match';
import type { Profile } from '../../../src/config/types';

const profile = (id: string, ball: Profile['ball'], owned = true): Profile => ({ id, name: id, ball, ballEquipmentVersion: 2, inventory: owned ? ['ball:logo', ball] : ['ball:logo'], country: 'DE', color: 'Orange', device: 'auto', skin: { id: 'naked', parts: [] } });
const start = (mode: '2p' | 'bot' | 'bots' = '2p') => {
  const app = createAppState({ createFxState, rng: seededRng(5) });
  app.session.mode = mode; app.session.devs = ['wasd', 'arrows'];
  const people = [profile('A', 'ball:earth'), profile('B', 'ball:swirl')];
  const deps = { rng: seededRng(7), profileOf: (side: 0 | 1) => people[side]! };
  expect(newGame(app, deps)).toBe(true);
  return { app, people, deps };
};

describe('match ball equipment', () => {
  it('snapshots both resolved participant balls and refreshes them on rematch', () => {
    const { app, people, deps } = start();
    expect(app.session).toHaveProperty('ballBySide', ['ball:earth', 'ball:swirl']);
    people.reverse();
    expect(app.session).toHaveProperty('ballBySide', ['ball:earth', 'ball:swirl']);
    newGame(app, deps);
    expect(app.session).toHaveProperty('ballBySide', ['ball:swirl', 'ball:earth']);
  });
  it('uses logo for bots and unowned equipment even if the resolver returns a profile', () => {
    const { app, people, deps } = start('bot');
    expect(app.session).toHaveProperty('ballBySide', ['ball:earth', DEFAULT_BALL]);
    people[0]!.inventory = ['ball:logo']; newGame(app, deps);
    expect(app.session).toHaveProperty('ballBySide', [DEFAULT_BALL, DEFAULT_BALL]);
  });
  it.each<BallId>(['ball:swirl', 'ball:present'])('equipping %s leaves seeded physics and spin unchanged', ball => {
    const a = start(), b = start();
    b.people[0]!.ball = ball; b.people[0]!.inventory.push(ball);
    newGame(a.app, { ...a.deps, rng: seededRng(99) }); newGame(b.app, { ...b.deps, rng: seededRng(99) });
    expect(matchConfig(a.app)).toEqual(matchConfig(b.app));
    expect(checksumMatch(a.app.session.match)).toEqual(checksumMatch(b.app.session.match));
    expect(a.app.session.record!.rng!.state()).toBe(b.app.session.record!.rng!.state());
    expect(b.app.session.ballBySide[0]).toBe(ball);
    const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
    for (let frame = 0; frame < 600; frame++) {
      for (const game of [a, b]) stepMatch(game.app.session.match, matchConfig(game.app), [idle, idle], game.app.session.record!.rng!);
      expect(checksumMatch(a.app.session.match)).toEqual(checksumMatch(b.app.session.match));
      expect(a.app.session.match.ball.ang).toBe(b.app.session.match.ball.ang);
    }
  });
});
