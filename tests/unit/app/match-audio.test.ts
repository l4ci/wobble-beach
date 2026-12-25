import { describe, expect, it, vi } from 'vitest';
import { createCrowdWatch, createMatchAudio } from '../../../src/app/match-audio';
import type { Crowd } from '../../../src/audio/crowd';
import type { gameSounds } from '../../../src/audio/game-sounds';
import { createFxState } from '../../../src/fx/state';
import { ReplayPlayer } from '../../../src/game/replay-player';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { replayFixture } from '../../support/replay-fixture';

const fakeCrowd = () => ({ hit: vi.fn(), point: vi.fn(), end: vi.fn(), matchPoint: vi.fn(), stop: vi.fn(), reset: vi.fn(), react: vi.fn() }) satisfies Crowd;
function setup() {
  const app = createAppState({ createFxState, rng: seededRng(1) }), S = app.session, crowd = fakeCrowd();
  const sounds = { hitSound: vi.fn(), pointSound: vi.fn(), matchEndSound: vi.fn() };
  S.mode = 'bot'; S.match.phase = 'play'; S.matchIdentity = 1;
  return { S, crowd, sounds, audio: createMatchAudio(app, sounds as unknown as typeof gameSounds, crowd) };
}

describe('match sounds with a crowd (#2878)', () => {
  it('passes the point sound of the settings and the winner on', () => {
    const { S, crowd, sounds, audio } = setup();
    S.pointSound = 'bell';
    audio.hitSound(1, true, 20); audio.pointSound(1); audio.matchPointSound!();
    expect(sounds.hitSound).toHaveBeenCalledExactlyOnceWith(1, true, 20); expect(crowd.hit).toHaveBeenCalledExactlyOnceWith(1, true);
    expect(sounds.pointSound).toHaveBeenCalledExactlyOnceWith('bell'); expect(crowd.point).toHaveBeenCalledExactlyOnceWith(1);
    expect(crowd.matchPoint).toHaveBeenCalledOnce();
  });

  it('a match end is lost where the device lost: against a bot and online, never for two players or bots', () => {
    const { S, crowd, audio } = setup();
    const end = (winner: 0 | 1): unknown => { audio.matchEndSound(winner, 'game'); return crowd.end.mock.lastCall![1]; };
    expect([end(0), end(1)]).toEqual(['won', 'lost']);
    S.mode = 'online'; S.online.side = 1; expect([end(0), end(1)]).toEqual(['lost', 'won']);
    for (const mode of ['2p', 'bots', 'tournament'] as const) { S.mode = mode; expect([end(0), end(1)]).toEqual(['won', 'won']); }
    S.mode = 'bot'; audio.matchEndSound(1, 'set'); expect(crowd.end).toHaveBeenLastCalledWith(1, 'set');
  });

  it('a replay takes its own side, not the mode that is set behind it', () => {
    const { S, crowd, sounds, audio } = setup();
    S.mode = '2p'; S.replayPlayer = Object.assign(new ReplayPlayer(), { doc: { ...replayFixture(300).doc, ownSide: 1 as const } });
    audio.matchEndSound(0, 'game');
    expect(sounds.matchEndSound).toHaveBeenCalledWith(S.pointSound, 'lost'); expect(crowd.end).toHaveBeenCalledWith(0, 'lost');
  });

  it('the attract match plays its ball and whistle, but has no crowd', () => {
    const { S, crowd, sounds, audio } = setup();
    S.attract = {} as NonNullable<typeof S.attract>;
    audio.pointSound(0); audio.matchPointSound!(); audio.matchEndSound(0, 'game');
    expect(sounds.pointSound).toHaveBeenCalledOnce(); expect(sounds.matchEndSound).toHaveBeenCalledOnce();
    for (const fn of [crowd.point, crowd.end, crowd.matchPoint]) expect(fn).not.toHaveBeenCalled();
  });
});

describe('the crowd stays with its match (#2878)', () => {
  it('plays on through the match and its result, stops on a pause and in the menu, starts afresh with a new match', () => {
    const { S, crowd } = setup(), watch = createCrowdWatch(S, crowd);
    watch(); crowd.reset.mockClear();
    for (const phase of ['play', 'point', 'setend', 'over'] as const) { S.match.phase = phase; watch(); }
    expect(crowd.stop).not.toHaveBeenCalled(); expect(crowd.reset).not.toHaveBeenCalled();
    S.match.phase = 'paused'; watch(); expect(crowd.stop).toHaveBeenCalledTimes(1);
    S.match.phase = 'countdown'; S.matchIdentity++; watch(); expect(crowd.reset).toHaveBeenCalledOnce();
    S.match.phase = 'menu'; watch(); expect(crowd.stop).toHaveBeenCalledTimes(2);
  });

  it('a replay stops it on pause, on a jump and on the way out, but not at its end', async () => {
    const { S, crowd } = setup(), watch = createCrowdWatch(S, crowd), player = new ReplayPlayer();
    await player.load(replayFixture(600).doc);
    S.match.phase = 'menu'; S.replayPlayer = player; player.play(); watch(); crowd.reset.mockClear(); crowd.stop.mockClear();
    for (let i = 0; i < 5; i++) { player.advance(); watch(); }
    expect(crowd.stop).not.toHaveBeenCalled(); expect(crowd.reset).not.toHaveBeenCalled();
    player.pause(); watch(); expect(crowd.stop).toHaveBeenCalledOnce();
    player.play(); player.seek(400); watch(); expect(crowd.reset).toHaveBeenCalledOnce();
    player.seek(599); watch(); crowd.stop.mockClear(); crowd.reset.mockClear();
    player.advance(); watch(); expect(player.playing).toBe(false);
    expect(crowd.stop).not.toHaveBeenCalled(); expect(crowd.reset).not.toHaveBeenCalled();
    S.replayPlayer = null; watch(); expect(crowd.reset).toHaveBeenCalledOnce();
  });
});
