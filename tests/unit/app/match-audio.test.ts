import { afterEach, describe, expect, it, vi } from 'vitest';
import { wireAudio } from '../../../src/app/audio-wiring';
import { createAmbienceWatch, createCrowdWatch, createMatchAudio } from '../../../src/app/match-audio';
import { crowd as matchCrowd, type Crowd } from '../../../src/audio/crowd';
import type { gameSounds } from '../../../src/audio/game-sounds';
import { unlockAudio } from '../../../src/audio/context';
import { createFxState } from '../../../src/fx/state';
import { ReplayPlayer } from '../../../src/game/replay-player';
import { createAppState } from '../../../src/game/state';
import type { GameMode } from '../../../src/config/rules';
import { seededRng } from '../../../src/sim/rng';
import { FakeAudioContext } from '../audio/fake-audio';
import { replayFixture } from '../../support/replay-fixture';

const fakeCrowd = () => ({ hit: vi.fn(), point: vi.fn(), end: vi.fn(), matchPoint: vi.fn(), stop: vi.fn(), reset: vi.fn(), react: vi.fn() }) satisfies Crowd;
function setup() {
  const app = createAppState({ createFxState, rng: seededRng(1) }), S = app.session, crowd = fakeCrowd();
  const sounds = { hitSound: vi.fn(), pointSound: vi.fn(), matchEndSound: vi.fn() };
  S.mode = 'bot'; S.match.phase = 'play'; S.matchIdentity = 1;
  return { S, crowd, sounds, audio: createMatchAudio(app, sounds as unknown as typeof gameSounds, crowd) };
}

/** A replay of a match in `mode` whose stored own side is `ownSide`. */
function replayOf(mode: GameMode, ownSide: 0 | 1): ReplayPlayer {
  const { doc } = replayFixture(300);
  return Object.assign(new ReplayPlayer(), { doc: { ...doc, ownSide, rules: { ...doc.rules, mode } } });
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
    S.mode = '2p'; S.replayPlayer = replayOf('online', 1);
    audio.matchEndSound(0, 'game');
    expect(sounds.matchEndSound).toHaveBeenCalledWith(S.pointSound, 'lost'); expect(crowd.end).toHaveBeenCalledWith(0, 'lost');
  });

  it('a replay ends like its live match in every mode, also a tournament that knows the player\'s side', () => {
    for (const mode of ['bot', '2p', 'bots', 'tournament', 'online'] as const) for (const winner of [0, 1] as const) {
      const live = setup(), replay = setup();
      live.S.mode = mode; live.S.online.side = 0; live.audio.matchEndSound(winner, 'game');
      replay.S.replayPlayer = replayOf(mode, 0); replay.audio.matchEndSound(winner, 'game');
      expect(replay.crowd.end.mock.calls, `${mode}, side ${winner} wins`).toEqual(live.crowd.end.mock.calls);
    }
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

describe('the background of the arena (#2880)', () => {
  /** Every wish the watch sends, as track ids; null is silence. */
  function watched() {
    const { S } = setup(), wishes: (string | null)[] = [];
    return { S, wishes, watch: createAmbienceWatch(S, { want: track => { wishes.push(track?.id ?? null); } }) };
  }
  it('starts with the match, asks once and not per tick, and ends with the match', () => {
    const { S, wishes, watch } = watched();
    S.arena = 'lake'; S.match.phase = 'menu'; watch(); expect(wishes).toEqual([]);
    for (const phase of ['countdown', 'play', 'point', 'setend', 'play'] as const) { S.match.phase = phase; for (let i = 0; i < 20; i++) watch(); }
    expect(wishes).toEqual(['lake']);
    S.match.phase = 'over'; watch(); watch(); expect(wishes).toEqual(['lake', null]);
  });
  it('is silent in a pause and while the online link is lost, and comes back', () => {
    const { S, wishes, watch } = watched();
    S.arena = 'moon'; watch(); S.match.phase = 'paused'; watch(); S.match.phase = 'play'; watch();
    expect(wishes).toEqual(['moon', null, 'moon']);
    S.mode = 'online'; S.online.phase = 'playing'; watch(); S.online.phase = 'reconnecting'; watch();
    expect(wishes).toEqual(['moon', null, 'moon', null]);
  });
  it('follows the arena a new match picked, and stays out of the attract match', () => {
    const { S, wishes, watch } = watched();
    S.arena = 'city'; watch(); S.arena = 'cove'; S.matchIdentity++; watch();
    expect(wishes).toEqual(['city', 'cove']);
    S.attract = {} as NonNullable<typeof S.attract>; watch(); expect(wishes.at(-1)).toBeNull();
  });
  it('stays silent in a replay, also over a match that goes on behind it', async () => {
    const { S, wishes, watch } = watched(), player = new ReplayPlayer(), { doc } = replayFixture(600);
    await player.load({ ...doc, rules: { ...doc.rules, custom: { ...doc.rules.custom, on: true, arena: 5 } } });
    S.arena = 'city'; S.replayPlayer = player; player.play(); watch(); player.advance(); watch();
    expect(wishes).toEqual([]);
    S.replayPlayer = null; watch(); expect(wishes).toEqual(['city']);
  });
  it('plays under a running match of others, also while it waits for its players, and ends with it (#2895)', () => {
    const { S, wishes, watch } = watched();
    const player = { live: true, status: 'loading', doc: { scenery: { arena: 'lake' } } };
    S.match.phase = 'menu'; S.replayPlayer = player as unknown as typeof S.replayPlayer; watch(); expect(wishes).toEqual([]);
    for (const status of ['playing', 'waiting', 'playing']) { player.status = status; watch(); }
    expect(wishes).toEqual(['lake']);
    player.status = 'over'; watch(); expect(wishes).toEqual(['lake', null]);
  });
});

describe('a hidden tab (#2878)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('stops the crowd when the tab is hidden, not when it comes back', () => {
    vi.stubGlobal('MutationObserver', class { observe(): void {} });
    const doc = Object.assign(new EventTarget(), { hidden: false, documentElement: {} }), stop = vi.spyOn(matchCrowd, 'stop');
    wireAudio(doc as unknown as Document, setup().S, () => false);
    doc.dispatchEvent(new Event('visibilitychange')); expect(stop).not.toHaveBeenCalled();
    doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); expect(stop).toHaveBeenCalledOnce();
    doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange')); expect(stop).toHaveBeenCalledOnce();
  });
  it('stops the arena background, and brings it back when the tab shows again (#2880)', async () => {
    vi.stubGlobal('MutationObserver', class { observe(): void {} });
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    vi.stubGlobal('fetch', async () => new Response(new ArrayBuffer(8)));
    FakeAudioContext.made = [];
    const samples = new Float32Array(48000 * 6).fill(0.3);
    FakeAudioContext.decode = () => Promise.resolve({ numberOfChannels: 1, sampleRate: 48000, length: samples.length, getChannelData: () => samples });
    const doc = Object.assign(new EventTarget(), { hidden: false, documentElement: {} }), { S } = setup();
    S.arena = 'cove';
    unlockAudio();
    const loops = () => FakeAudioContext.made.flatMap(c => c.sources).filter(s => s.loop), playing = () => loops().filter(s => s.stopAt === null).length;
    const wiring = wireAudio(doc as unknown as Document, S, () => false);
    wiring.frame(); await vi.waitFor(() => expect(playing()).toBe(1));
    doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); expect(playing()).toBe(0);
    doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange')); expect(playing()).toBe(1); expect(loops()).toHaveLength(2);
    S.match.phase = 'paused'; wiring.frame(); expect(playing()).toBe(0);
  });
});
