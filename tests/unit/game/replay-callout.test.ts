import { describe, expect, it, vi } from 'vitest';
import type { GameMode } from '../../../src/config/rules';
import { QUIPS } from '../../../src/data/quips';
import * as effects from '../../../src/game/effects-bridge';
import { ReplayPlayer } from '../../../src/game/replay-player';
import type { Side } from '../../../src/sim/types';
import { replayFixture } from '../../support/replay-fixture';

/** Plays a replay and lists, per point without a fault, who won and which text list the callout came from. */
async function callouts(mode: GameMode, ownSide?: Side, shared = false): Promise<Set<string>> {
  const { doc } = replayFixture(6000, { mode });
  const player = new ReplayPlayer(), seen = new Set<string>();
  await player.load(ownSide === undefined ? doc : { ...doc, ownSide }, shared);
  player.play();
  while (player.playing) player.advance(events => {
    for (const e of events) if (e.kind === 'point' && !e.greedy) {
      const text = player.hud.zoomFx?.text;
      seen.add(`${e.winner} ${text === QUIPS.player[0] ? 'cheer' : text === QUIPS.bot[0] ? 'lost' : text}`);
    }
  });
  return seen;
}

describe('point callouts of a replay (#2887)', () => {
  it('an online replay shows them from the own side', async () => {
    expect(await callouts('online', 0)).toEqual(new Set(['0 cheer', '1 lost']));
    expect(await callouts('online', 1)).toEqual(new Set(['0 lost', '1 cheer']));
  });
  it('an online replay without an own side cheers for the winner', async () => {
    expect(await callouts('online')).toEqual(new Set(['0 cheer', '1 cheer']));
  });
  it('a shared online replay cheers for the winner: its own side is the player who shared it', async () => {
    for (const own of [0, 1] as const) expect(await callouts('online', own, true)).toEqual(new Set(['0 cheer', '1 cheer']));
  });
  it('a shared bot replay keeps its callouts: the player is always on the left', async () => {
    expect(await callouts('bot', undefined, true)).toEqual(new Set(['0 cheer', '1 lost']));
  });
  it('uses the touch limit of the recorded rules', async () => {
    const { doc } = replayFixture(300, { mode: 'online' }), limits: (number | undefined)[] = [];
    const bridge = vi.spyOn(effects, 'handleSimEvents').mockImplementation((_, s) => { limits.push(s.maxTouches?.(0)); });
    await new ReplayPlayer().load({ ...doc, rules: { ...doc.rules, maxTouches: 99 } });
    bridge.mockRestore();
    expect(new Set(limits)).toEqual(new Set([99]));
  });
  it('the other modes keep their callouts, also a tournament that knows the player\'s side', async () => {
    expect(await callouts('bot')).toEqual(new Set(['0 cheer', '1 lost']));
    for (const mode of ['2p', 'bots'] as const) expect(await callouts(mode), mode).toEqual(new Set(['0 cheer', '1 cheer']));
    expect(await callouts('tournament', 0)).toEqual(new Set(['0 cheer', '1 cheer']));
  });
});
