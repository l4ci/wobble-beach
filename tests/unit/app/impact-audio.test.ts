import { expect, it, vi } from 'vitest';
import { createFrame } from '../../../src/app/frame';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { IDLE } from '../../../src/sim/input-frame';
import { BLOB_R_UP, BLOB_UP_Y } from '../../../src/config/constants';
import type { EffectSinks } from '../../../src/game/effects-bridge';

it('passes the confirmed post-hit speed to audio without extending sim events', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session;
  s.mode = '2p'; s.match.phase = 'play'; s.fx.gimmicks = false;
  const b = s.match.blobs[0];
  Object.assign(s.match.ball, { x: b.x, y: b.y - BLOB_UP_Y - BLOB_R_UP - s.ballR + 1, vx: 1, vy: 2 });
  const hitSound = vi.fn();
  const sinks = new Proxy({ hitSound }, { get: (target, key) => key in target ? target[key as keyof typeof target] : () => {} }) as unknown as EffectSinks;
  const frame = createFrame({ app, scenery: { clouds: [], glitter: [], sandTex: {} as HTMLCanvasElement },
    rng: seededRng(2), ctx: {} as CanvasRenderingContext2D, sinks,
    visibleScreen: () => null, input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  frame.step();
  expect(hitSound).toHaveBeenCalledOnce();
  expect(hitSound.mock.calls[0]![2]).toBeCloseTo(Math.hypot(s.match.ball.vx, s.match.ball.vy), 10);
});

it('takes online audio speed from confirmed state instead of the prediction preview', async () => {
  const session = await import('../../../src/game/session');
  const tick = vi.spyOn(session, 'tickGame').mockImplementation((app, deps) => {
    app.session.match.frame++;
    deps.sinks.hitSound(0, true);
  });
  try {
    const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
    s.mode = 'online'; s.online.phase = 'playing'; s.match.phase = 'play';
    Object.assign(s.match.ball, { vx: 3, vy: 4 });
    const preview = structuredClone(s.match); preview.ball.vx = 100;
    s.online.runner = { preview, netStats: () => ({ corrections: 1 }) } as typeof s.online.runner;
    const hitSound = vi.fn();
    const frame = createFrame({ app, scenery: { clouds: [], glitter: [], sandTex: {} as HTMLCanvasElement },
      ctx: {} as CanvasRenderingContext2D, sinks: { hitSound } as unknown as EffectSinks,
      visibleScreen: () => null, input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
      syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
    });
    frame.step();
    expect(hitSound).toHaveBeenCalledExactlyOnceWith(0, true, 5);
  } finally { tick.mockRestore(); }
});

it('uses replay contact velocity without reading the live match or entering progression sinks', async () => {
  const { ReplayPlayer } = await import('../../../src/game/replay-player');
  const { replayFixture } = await import('../../support/replay-fixture');
  const player = new ReplayPlayer(); await player.load(replayFixture().doc);
  vi.spyOn(player, 'advance').mockImplementation(events => {
    player.match.frame++; Object.assign(player.match.ball, { vx: 5, vy: 12 });
    events?.([{ kind: 'hit', idx: 1, smash: false, x: player.match.ball.x, y: player.match.ball.y }]);
  });
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.replayPlayer = player; app.session.match.ball.vx = 100;
  const hitSound = vi.fn(), forbidden = vi.fn();
  const frame = createFrame({ app, scenery: { clouds: [], glitter: [], sandTex: {} as HTMLCanvasElement },
    ctx: {} as CanvasRenderingContext2D, sinks: { hitSound, spawnParticles() {}, onGameOver: forbidden, onBallContact: forbidden } as unknown as EffectSinks,
    visibleScreen: () => 'm-replay-viewer', input: { poll: forbidden, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    syncTiltUi: forbidden, renderGameOver: forbidden, renderOnlineOverlays: forbidden,
  });
  frame.step();
  expect(hitSound).toHaveBeenCalledExactlyOnceWith(1, false, 13);
  expect(forbidden).not.toHaveBeenCalled();
});

it('a replay plays each jump, landing and ground point once, from its own events (#2877)', async () => {
  const { ReplayPlayer } = await import('../../../src/game/replay-player');
  const { replayFixture } = await import('../../support/replay-fixture');
  const player = new ReplayPlayer(); await player.load(replayFixture().doc);
  vi.spyOn(player, 'advance').mockImplementation((events, matchPoint) => {
    player.match.frame++;
    const point = { kind: 'point', winner: 0, reason: 'ground', greedy: false, x: 0, y: 0 } as const;
    events?.([{ kind: 'jump', idx: 1, x: 10 }, { kind: 'land', idx: 0, x: 20 }, point, { ...point, winner: 1, reason: 'touches', ends: 'game' }, { kind: 'countdownTick', n: 1 }]);
    matchPoint?.();
  });
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.replayPlayer = player;
  const jumpSound = vi.fn(), landSound = vi.fn(), sandSound = vi.fn(), pointSound = vi.fn(), matchEndSound = vi.fn(), matchPointSound = vi.fn(), countdownSound = vi.fn();
  const frame = createFrame({ app, scenery: { clouds: [], glitter: [], sandTex: {} as HTMLCanvasElement },
    ctx: {} as CanvasRenderingContext2D, sinks: { jumpSound, landSound, sandSound, sandSpray() {}, pointSound, matchEndSound, matchPointSound, countdownSound } as unknown as EffectSinks,
    visibleScreen: () => 'm-replay-viewer', input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  frame.step();
  expect(jumpSound).toHaveBeenCalledExactlyOnceWith(1);
  expect(landSound).toHaveBeenCalledExactlyOnceWith(0);
  expect(sandSound).toHaveBeenCalledOnce();
  expect(pointSound).toHaveBeenCalledExactlyOnceWith(0);
  expect(matchEndSound).toHaveBeenCalledExactlyOnceWith(1, 'game');
  expect(countdownSound).toHaveBeenCalledExactlyOnceWith(1);
  expect(matchPointSound).toHaveBeenCalledOnce();
});
