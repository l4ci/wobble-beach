import { setCameraTarget } from '../../../src/game/camera';
import { setFit, view as liveView } from '../../../src/render/view';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { selectWeeklyEvent } from '../../../src/game/weekly-event';
import { createFxState } from '../../../src/fx/state';
import { blobBallCollision } from '../../../src/sim/collision';
import { matchConfig } from '../../../src/game/session';
import { pointFor } from '../../../src/sim/rules';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import { snapshotMatch } from '../../../src/sim/snapshot';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadArenaArt, settleHomeArena } from '../../../src/app/arena-load';
import * as draw from '../../../src/render/draw';
import { selectTeam } from '../../../src/game/team-match';
import { createFrame as createAppFrame, type FrameDeps } from '../../../src/app/frame';
import * as gameView from '../../../src/app/game-view';
import { hudLabels } from '../../../src/render/hud';
import { prepareParticipantMarks } from '../../../src/render/participant-marks';
import { createAppState } from '../../../src/game/state';
import { onlineMatch } from '../../../src/game/online-match';
import { watchedMatchDoc } from '../../../src/game/online-log';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { seededRng } from '../../../src/sim/rng';
import { checksumMatch } from '../../../src/sim/checksum';
import { sceneFx } from '../../../src/fx/scene-fx';
import { kiteGeometry, quadraticPoint } from '../../../src/fx/gimmick-geometry';
import { IDLE } from '../../../src/sim/input-frame';

/** The frame as the app builds it once a match loaded the game view (#2088): with the HUD. */
const createFrame = (d: FrameDeps) => createAppFrame({ hud: () => gameView, ...d });
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { handChannel } from '../net/fake-channel';
import type { ColorName } from '../../../src/data/colors';
import type { SeasonId } from '../../../src/data/seasons';
import { normProfile } from '../../../src/storage/profile-codec';
import { applyColors, toMainMenu } from '../../../src/game/session';
import type { ScreenId } from '../../../src/config/screens';
import type { Scene } from '../../../src/render/draw';
import { newPlayerStats } from '../../../src/tournament/model';

import { queueDraw } from '../fx/scenery-helpers';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function sceneryFixture(): Pick<Scene['decor'], 'clouds' | 'glitter' | 'sandTex'> {
  return { clouds: [], glitter: [], sandTex: { width: 1000, height: 135 } as HTMLCanvasElement };
}

it('presents supplied scenery objects and steps only its own clouds', () => {
  const scenery = sceneryFixture(), otherScenery = sceneryFixture();
  scenery.clouds.push({ x: 100, y: 50, s: .4, v: 2, a: 1, img: {} as HTMLCanvasElement });
  otherScenery.clouds.push({ ...scenery.clouds[0] });
  scenery.glitter.push({ dx: 1, dy: 2, w: 3, p: 4 });
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.match.phase = 'paused';
  const deps = { app, ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE] as const, look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  };
  const frame = createFrame({ ...deps, scenery });
  const otherFrame = createFrame({ ...deps, app: createAppState({ createFxState, rng: seededRng(2) }), scenery: otherScenery });
  const decor = frame.buildScene().decor;
  expect(decor.clouds).toBe(scenery.clouds);
  expect(decor.glitter).toBe(scenery.glitter);
  expect(decor.sandTex).toBe(scenery.sandTex);
  frame.step();
  expect(scenery.clouds[0].x).toBe(102);
  expect(otherFrame.buildScene().decor.clouds[0].x).toBe(100);
});

it.each([
  ['2p', ['Mara', 'Niko'], ['Lina', 'Omar']],
  ['bot', ['Mara', 'Bot Right'], ['Lina', 'Bot Renamed']],
  ['bots', ['Bot Left', 'Bot Right'], ['Bot Changed', 'Bot Renamed']],
  ['tournament', ['Tour Left', 'Tour Right'], ['Tour Changed', 'Tour Renamed']],
  ['online', ['Peer Left', 'Peer Right'], ['Peer Changed', 'Peer Renamed']],
] as const)('derives live %s scene names from the supplied app', (mode, initial, renamed) => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session;
  s.mode = mode; s.playerNames = ['Mara', 'Niko'];
  s.botIdentities = [
    { name: 'Bot Left', skin: { id: 'bumps', parts: [] } },
    { name: 'Bot Right', skin: { id: 'bumps', parts: [] } },
  ];
  s.tour.cur = {
    a: { name: 'Tour Left', color: 'Blau', device: 'wasd', profileId: null, stats: newPlayerStats() },
    b: { name: 'Tour Right', color: 'Orange', device: 'arrows', profileId: null, stats: newPlayerStats() },
    m: { a: 0, b: 1, srcA: null, srcB: null, winner: null, done: false, score: '', label: '' },
  };
  s.online.cosmetics[0].name = 'Peer Left'; s.online.cosmetics[1].name = 'Peer Right';
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  expect(frame.buildScene().names).toEqual(initial);
  s.playerNames = ['Lina', 'Omar'];
  s.botIdentities[0]!.name = 'Bot Changed'; s.botIdentities[1]!.name = 'Bot Renamed';
  s.tour.cur.a.name = 'Tour Changed'; s.tour.cur.b.name = 'Tour Renamed';
  s.online.cosmetics[0].name = 'Peer Changed'; s.online.cosmetics[1].name = 'Peer Renamed';
  expect(frame.buildScene().names).toEqual(renamed);
});

it('shows no level and no flag in a team match, whoever else has a profile on this device (#3000)', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session, look = { name: 'Mara', color: 'Blau' as const, skin: { id: 'bumps', parts: [] } };
  s.playerLevels = [12, 34]; s.playerCountries = ['DE', 'FR'];
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  s.mode = '2p'; s.match.phase = 'play';
  expect(frame.buildScene()).toMatchObject({ levels: [12, 34], countries: ['DE', 'FR'] });
  selectTeam(s, [false, true, false, true], 1, { looks: [look, look, look, look] });
  expect(frame.buildScene()).toMatchObject({ levels: [null, null], countries: [null, null] });
});

it('reads live injected seasons for cosmetic spawns without changing the match RNG', () => {
  const run = (seasonal: boolean) => {
    const rng = seededRng(8);
    const app = createAppState({ createFxState, rng });
    const s = app.session;
    s.match.phase = 'paused'; s.fx.gimmicks = true; s.fx.sea = true;
    let seasons: readonly ('halloween')[] = [];
    const frame = createFrame({ app, scenery: sceneryFixture(), rng, fxRng: { next: () => 19.5 / 21 },
      seasons: () => seasons, ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
      input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
      sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
    });
    queueDraw(s.fxState, 'castle'); frame.step();
    expect(s.fxState.gimmicks.map(g => g.type)).toEqual(['castle']);
    s.fxState.gimmicks.length = 0;
    if (seasonal) seasons = ['halloween'];
    queueDraw(s.fxState, 'castle'); frame.step();
    expect(s.fxState.gimmicks.map(g => g.type)).toEqual([seasonal ? 'pumpkins' : 'castle']);
    return { rng: rng.state(), match: s.match };
  };
  expect(run(true)).toEqual(run(false));
});

it.each([
  ['newYear', false, 'rocket', 'fireworks', 'rocket'],
  ['midsummer', true, 'gulls', 'fireflies', 'bats'],
] as const)('passes reduced-motion preferences into %s selection', (season: SeasonId, night, drawn, ordinary, reduced) => {
  const app = createAppState({ createFxState, rng: seededRng(8) });
  const s = app.session;
  s.match.phase = 'paused'; s.daytime = night ? 'night' : 'noon';
  s.fx.gimmicks = true; s.fx.sea = true;
  let reduce = false;
  const frame = createFrame({ app, scenery: sceneryFixture(), seasons: () => [season], reducedMotion: () => reduce,
    ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  for (const [preference, expected] of [[false, ordinary], [true, reduced]] as const) {
    reduce = preference; s.fxState.gimmicks.length = 0;
    queueDraw(s.fxState, drawn); frame.step();
    expect(s.fxState.gimmicks.map(g => g.type)).toEqual([expected]);
  }
});

it('1242 runs no gimmicks in Purist, restores them outside it and uses the effective daytime for new ones', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session;
  s.match.phase = 'paused'; s.daytime = 'night'; s.daytimePin = 'night'; s.purist = true;
  s.fx.gimmicks = true; s.fx.sea = true;
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  queueDraw(s.fxState, 'gulls', { second: true }); frame.step();
  expect(s.fxState.gimmicks).toEqual([]);   // Purist: gimmicks are off, whatever the stored switch says
  expect(s.fx.gimmicks).toBe(true);   // the stored choice stays
  s.purist = false; queueDraw(s.fxState, 'gulls', { second: true }); frame.step();
  expect(s.fxState.gimmicks.map(g => g.type)).toEqual(['bats']);   // gulls by day, bats at night
  s.purist = true; frame.step();
  expect(s.fxState.gimmicks).toEqual([]);
  expect([s.daytime, s.daytimePin]).toEqual(['night', 'night']);
});

it.each(['bot', '2p', 'bots', 'tournament', 'online'] as const)('uses live local noon lighting and shadows in %s, including paused draws', mode => {
  vi.stubGlobal('Path2D', class { ellipse() {} });
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session;
  s.mode = mode; s.daytime = 'night'; s.daytimePin = 'night'; s.fx.shadows = true;
  const stops: string[] = [], ellipses: unknown[][] = [];
  const ctx = new Proxy({ canvas: { width: 1000, height: 600 } }, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
      if (String(key).includes('Gradient')) return () => ({ addColorStop: (_at: number, color: string) => stops.push(color) });
      if (key === 'ellipse') return (...args: unknown[]) => {
        if (Reflect.get(target, 'fillStyle') === 'rgba(0,0,0,.18)') ellipses.push(args);
      };
      return () => {};
    },
  }) as unknown as CanvasRenderingContext2D;
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  for (const phase of ['menu', 'play', 'paused'] as const) {
    s.match.phase = phase;
    const before = structuredClone({ match: s.match, profile: s.profile, online: s.online.cosmetics });
    s.purist = true; stops.length = 0; ellipses.length = 0;
    frame.draw();
    expect(stops).toContain('#1b4fa8');
    expect(stops).not.toContain('#0b1838');
    expect(ellipses.length, 'noon restores the character/net shadows').toBeGreaterThan(0);
    s.purist = false; stops.length = 0; ellipses.length = 0;
    frame.draw();
    expect(stops).toContain('#0b1838');
    expect(stops).not.toContain('#1b4fa8');
    expect(ellipses).toHaveLength(0);
    expect({ match: s.match, profile: s.profile, online: s.online.cosmetics }).toEqual(before);
    expect([s.daytime, s.daytimePin]).toEqual(['night', 'night']);
  }
});

it('switches colour effects live with Purist mode on the rendered scene', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  expect(frame.buildScene()).toMatchObject({ colorEffects: true });
  app.session.purist = true;
  expect(frame.buildScene()).toMatchObject({ colorEffects: false });
  app.session.purist = false;
  expect(frame.buildScene()).toMatchObject({ colorEffects: true });
});

it('previews the wardrobe color through the renderer without changing an existing profile or match', () => {
  vi.stubGlobal('Path2D', class { ellipse() {} });
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  const s = app.session;
  s.profile = normProfile({ name: 'Existing', color: 'Blau' }, () => 'existing')!;
  s.profiles = [s.profile]; s.playerColor = 'Blau';
  applyColors(app, false, rng);
  const before = structuredClone({ profile: s.profile, profiles: s.profiles, playerColor: s.playerColor, resolvedColor: s.resolvedColor, match: s.match });
  const fills: unknown[] = [];
  const ctx = new Proxy({ canvas: { width: 1000, height: 600 }, fillStyle: '' }, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      if (key === 'fill') return () => fills.push(target.fillStyle);
      if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
      if (String(key).includes('Gradient')) return () => ({ addColorStop() {} });
      return () => {};
    },
  }) as unknown as CanvasRenderingContext2D;
  let screen: ScreenId = 'm-inventory';
  let preview: ColorName | null = 'Orange';
  const deps = {
    app, scenery: sceneryFixture(), ctx, visibleScreen: () => screen, menuColorPreview: () => preview,
    input: { poll() {}, sample: () => [IDLE, IDLE] as const, look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  };
  const frame = createFrame(deps);
  frame.draw();
  expect(fills, 'opening must show the tried-on Orange instead of saved Blue').toContain('#ff7a1a');
  preview = 'Pink'; fills.length = 0; frame.draw();
  expect(fills).toContain('#ff4fa3');
  expect(s).toMatchObject(before);
  screen = 'm-settings'; fills.length = 0; frame.draw();
  expect(fills).toContain('#2f8cff');
  expect(fills).not.toContain('#ff4fa3');
  screen = 'm-onboard'; fills.length = 0; frame.draw();
  expect(fills, 'the welcome form shows its own wobble').not.toContain('#2f8cff');
  screen = 'm-inventory'; preview = null; fills.length = 0; frame.draw();
  expect(fills).toContain('#2f8cff');
  preview = 'Pink'; s.match.phase = 'play'; fills.length = 0; frame.draw();
  expect(fills).not.toContain('#ff4fa3');
});

it('draws the online preview world and the confirmed score through the real renderer', () => {
  vi.stubGlobal('Path2D', class { ellipse() {} });
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const channel = handChannel();
  onlineMatch(app).start({ side: 0, channel, build: 'test', result: { daytime: 'noon', seasons: [], 
    seed: 42, maxPredictionTicks: 8, delay: 2, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } },
    cosmetics: [{ name: 'A', color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null }, { name: 'B', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null }],
  } });
  const match = app.session.match;
  match.phase = 'play'; Object.assign(match.ball, { x: 400, y: 100, vx: 2, vy: -2 });
  match.score = [3, 4];
  const calls: { method: string; args: unknown[] }[] = [];
  const ctx = new Proxy({ canvas: { width: 1000, height: 600 } }, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
      if (String(key).includes('Gradient')) return () => ({ addColorStop() {} });
      return (...args: unknown[]) => { calls.push({ method: String(key), args }); };
    },
  }) as unknown as CanvasRenderingContext2D;
  const sinks = new Proxy({ hud: app.session.hud, faces: app.session.faces }, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as EffectSinks;
  const poll = vi.fn(); let now = 0;
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx, now: () => now, visibleScreen: () => null, input: { poll, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } }, sinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {} });
  frame.step(); frame.step();
  const before = match.ball.x;
  frame.step(); frame.draw();
  expect(calls.some(c => c.method === 'translate' && c.args[0] === before + 2 && c.args[1] === app.session.online.runner?.preview.ball.y), 'presented ball must advance while contact-free input is pending').toBe(true);
  expect(match.ball.x).toBe(before);
  // Give the preview a deliberately conflicting score: the renderer must still use canonical results.
  app.session.online.runner!.preview.score = [7, 8]; calls.length = 0;
  frame.draw();
  const scoreText = calls.filter(c => c.method === 'fillText' && c.args[2] === 0).map(c => c.args[0]);
  expect(scoreText).toContain('3'); expect(scoreText).toContain('4');
  expect(scoreText).not.toContain('7'); expect(scoreText).not.toContain('8');
  for (let i = 0; i < 20; i++) frame.step();
  expect(poll, 'device observations must continue while sampling waits').toHaveBeenCalledTimes(23);
  expect(app.session.online.runner!.netStats().maxFrameGapMs).toBe(0);
  now = 250; frame.draw();
  expect(app.session.online.runner!.netStats().frameGapMs).toBe(250);
  app.session.online.phase = 'ended'; calls.length = 0; frame.draw();
  expect(calls.some(c => c.method === 'translate' && c.args[0] === match.ball.x && c.args[1] === match.ball.y), 'ended online matches must render the canonical world').toBe(true);
});

it('keeps simulation and rewards identical after decor cleanup, later spawns and extra rocket draws', () => {
  vi.stubGlobal('Path2D', class { ellipse() {} });
  const run = (extraDraws: number, collapse: boolean) => {
    const sim = seededRng(347), cosmetic = seededRng(811);
    vi.spyOn(Math, 'random').mockImplementation(() => sim.next());
    const app = createAppState({ createFxState, rng: sim });
    const s = app.session;
    s.profile = normProfile({ name: 'Isolation', color: 'Blau' }, () => 'isolation')!;
    s.profiles = [s.profile];
    s.match.phase = 'play'; s.mode = 'bot'; s.fx.gimmicks = true; s.fx.particles = true;
    const queued = queueDraw(s.fxState, 'castle', { atTick: 60 });
    s.fxState.gimmicks.push(
      { type: 'castle', x: 150, y: 580, t: 0, dir: 1, done: false, fall: 0 },
      { type: 'rocket', x: 200, y: 200, t: 0, dir: 1, done: false, v: 0, vy: 0, trail: [] },
      { type: 'cruise', x: 500, y: 446, t: 0, dir: 1, done: false, v: .25 },
      { type: 'kite', x: 600, y: 100, t: 0, dir: 1, done: false, v: .6, col: ['#fff', '#000'] },
    );
    if (collapse) {
      const untouched = structuredClone({ match: s.match, profile: s.profile, stats: s.stats, streaks: s.streaks });
      const env = { fx: s.fx, viewY0: 0, phase: s.match.phase, ball: s.match.ball, ballR: s.ballR, blobs: s.match.blobs, clouds: [] };
      sceneFx(s.fxState, cosmetic, env, 150, 570, true);
      sceneFx(s.fxState, cosmetic, env, 500, 430, true);
      const point = quadraticPoint(kiteGeometry(s.fxState.gimmicks[3]!, true).string, .5);
      sceneFx(s.fxState, cosmetic, env, point.x, point.y, true);
      expect(s.fxState.gimmicks[0]).toMatchObject({ fall: 1 });
      expect(s.fxState.gimmicks[2]).toMatchObject({ sinking: { elapsed: 0 } });
      expect(s.fxState.gimmicks[3]).toMatchObject({ cut: { elapsed: 0, point: { x: expect.closeTo(point.x, 3), y: expect.closeTo(point.y, 3) } } });
      expect({ match: s.match, profile: s.profile, stats: s.stats, streaks: s.streaks }).toEqual(untouched);
    }
    const ctx = new Proxy({ canvas: { width: 800, height: 600 } }, {
      get(target, key) {
        if (key in target) return Reflect.get(target, key);
        if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
        if (String(key).includes('Gradient')) return () => ({ addColorStop() {} });
        return () => {};
      },
    }) as unknown as CanvasRenderingContext2D;
    const sinks = new Proxy({ hud: s.hud, faces: s.faces, rand: () => cosmetic.next(), mode: () => s.mode, blobColor: () => '#fff', nameOf: () => 'A' }, {
      get: (target, key) => Reflect.get(target, key) ?? (() => {}),
    }) as unknown as EffectSinks;
    const deps = { app, scenery: sceneryFixture(), ctx, rng: sim, fxRng: cosmetic, visibleScreen: () => null,
      input: { poll() {}, sample: () => [IDLE, IDLE] as const, look: { x: 0, y: 0 } },
      sinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
    };
    const frame = createFrame(deps);
    const checkpoints: unknown[] = [];
    let crossedSpawn = false;
    for (let tick = 0; tick < 1900; tick++) {
      frame.step();
      if (tick > 100 && s.fxState.scenery.next !== queued) crossedSpawn = true;
      if (tick < 60) for (let draw = 0; draw < extraDraws; draw++) frame.draw();
      if (tick % 60 === 0) checkpoints.push({ checksum: checksumMatch(s.match), rng: sim.state() });
    }
    expect(crossedSpawn, 'must pass the automatic spawn after the cleanup-dependent first attempt').toBe(true);
    expect(s.fxState.gimmicks.some(g => g.type === 'castle')).toBe(!collapse);
    const result = { checkpoints, rng: sim.state(), score: s.match.score, stats: s.match.stats, profileStats: s.stats, profile: s.profile, streaks: s.streaks };
    vi.restoreAllMocks();
    return result;
  };
  const ordinary = run(0, false);
  expect(run(0, true), 'cleanup must not change later simulation RNG draws').toEqual(ordinary);
  expect(run(3, true), 'render frequency must not change simulation or rewards').toEqual(ordinary);
});

/** Texts of a HUD frame drawn after the label marks have settled: the frame holds a label back while its mark decodes (#1460). */
async function labelTexts(configure: (app: ReturnType<typeof createAppState>) => void, firstFrame: string[] = [], ys?: { first: Map<string, number>; then: Map<string, number> }): Promise<string[]> {
  vi.stubGlobal('Path2D', class { ellipse() {} });
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.playerNames = ['A', 'B'];
  configure(app);
  app.session.match.phase = 'play';
  const texts: string[] = [];
  const ctx = new Proxy({ canvas: { width: 1000, height: 600 } }, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      if (key === 'fillText') return (t: string, _x: number, y: number) => { texts.push(t); ys?.[drawn ? 'then' : 'first'].set(t, y); };
      if (key === 'measureText') return (text: string) => ({ width: text.length });
      if (String(key).includes('Gradient')) return () => ({ addColorStop() {} });
      return () => {};
    },
  }) as unknown as CanvasRenderingContext2D;
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx, visibleScreen: () => null, input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {} });
  let drawn = false;
  frame.draw();
  firstFrame.push(...texts);
  await new Promise(resolve => { setTimeout(resolve, 0); });   // no Image in Node: the requested decodes fail at once and release their labels
  texts.length = 0;
  drawn = true;
  frame.draw();
  return texts;
}
const onlineWithMeta = (app: ReturnType<typeof createAppState>) => onlineMatch(app).start({ side: 0, channel: handChannel(), build: 'test', result: { daytime: 'noon', seasons: [], 
  seed: 42, maxPredictionTicks: 8, delay: 2, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: 'A', color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'ball:earth', country: 'DE', level: 4 }, { name: 'B', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:swirl', country: 'FR', level: 9 }],
} });

it('HUD draws name and level (the flag is a drawn mark, not text) for both humans; Purist drops only the level', async () => {
  expect(await labelTexts(onlineWithMeta)).toEqual(expect.arrayContaining(['A (Lv 4)', 'B (Lv 9)']));
  const purist = await labelTexts(app => { onlineWithMeta(app); app.session.purist = true; });
  expect(purist).toEqual(expect.arrayContaining(['A', 'B']));
  expect(purist.some(t => t.includes('Lv'))).toBe(false);
});

it('HUD holds a label back while its flag decodes, then draws it (#1460: marks decode on demand)', async () => {
  // JP is used by no other test in this file, so its flag is requested for the first time here.
  const japan = (app: ReturnType<typeof createAppState>) => { app.session.mode = 'bot'; app.session.level = 2; app.session.playerLevels = [5, null]; app.session.playerCountries = ['JP', null]; };
  const first: string[] = [];
  await labelTexts(japan, first);
  expect(first).not.toContain('A (Lv 5)');
  expect(await labelTexts(japan)).toContain('A (Lv 5)');
});

it('a held two-line label still reserves its height, so the reason line does not move when the flag arrives (#1460)', async () => {
  // KR is used by no other test in this file. The fake measures one unit per character, so this name wraps to two lines.
  const long = 'Word '.repeat(25).trim();
  const korea = (app: ReturnType<typeof createAppState>) => {
    app.session.mode = 'bot'; app.session.level = 2; app.session.playerNames = [long, 'B']; app.session.playerLevels = [5, null]; app.session.playerCountries = ['KR', null];
    app.session.hud.reason = 'out'; app.session.hud.reasonTimer = 30;
  };
  const ys = { first: new Map<string, number>(), then: new Map<string, number>() }, first: string[] = [];
  const then = await labelTexts(korea, first, ys);
  expect(first.some(t => t.startsWith('Word'))).toBe(false);
  expect(then.some(t => t.startsWith('Word'))).toBe(true);
  expect(ys.first.get('OUT')).toBe(ys.then.get('OUT'));
});

it('HUD draws name and difficulty (the robot is a drawn mark) for a bot, with Purist on or off', async () => {
  for (const purist of [false, true]) {
    const texts = await labelTexts(app => { app.session.mode = 'bot'; app.session.level = 2; app.session.purist = purist; app.session.playerLevels = [5, null]; app.session.playerCountries = ['AT', null]; });
    expect(texts).toContain('BOT (Schwer)');
    expect(texts).toContain(purist ? 'A' : 'A (Lv 5)');
  }
});

it('presents the isolated replay with recorded names, skins, faces, ball and HUD; no live progression or input', async () => {
  const { ReplayPlayer } = await import('../../../src/game/replay-player');
  const { replayFixture } = await import('../../support/replay-fixture');
  const { doc } = replayFixture();
  const player = new ReplayPlayer(); await player.load(doc); player.seek(1000); player.play();
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.replayPlayer = player;
  const before = structuredClone({ match: app.session.match, stats: app.session.stats, profile: app.session.profile, streaks: app.session.streaks });
  const calls: { method: string; args: unknown[] }[] = [];
  vi.stubGlobal('Path2D', class { ellipse() {} });
  const ctx = new Proxy({ canvas: { width: 1000, height: 600 } }, { get(target, key) {
    if (key in target) return Reflect.get(target, key);
    if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
    if (String(key).includes('Gradient')) return () => ({ addColorStop() {} });
    return (...args: unknown[]) => calls.push({ method: String(key), args });
  } }) as unknown as CanvasRenderingContext2D;
  const forbidden = vi.fn(), sound = vi.fn(), sample = vi.fn(() => [IDLE, IDLE] as const);
  const scenery = sceneryFixture();
  const sinks = new Proxy({ hitSound: sound, wallSound: sound, netSound: sound, jumpSound: sound, landSound: sound, sandSound: sound, pointSound: sound, matchEndSound: sound, countdownSound: sound, serveSound: sound, spawnParticles() {}, sandSpray() {} }, {
    get: (t, k) => Reflect.get(t, k) ?? forbidden,
  }) as unknown as EffectSinks;
  const frame = createFrame({ app, scenery, ctx, hudSafeTop: () => 30, visibleScreen: () => 'm-replay-viewer', input: { poll: forbidden, sample, look: { x: 0, y: 0 } }, sinks, syncTiltUi: forbidden, renderGameOver: forbidden, renderOnlineOverlays: forbidden, renderMatchStatus: forbidden });
  for (let i = 0; i < doc.length; i++) frame.step();
  // The label marks decode once per module (#1460); settle them as the boot does, so the HUD does not hold the labels back
  // when no earlier test in this file requested the same marks.
  const marked = frame.buildScene();
  await prepareParticipantMarks(hudLabels(marked.names, marked.levels, marked.countries, marked.rules, marked.showLevel, marked.replay).map(label => label.mark));
  frame.draw();
  const scene = frame.buildScene();
  const { BALL_STYLES } = await import('../../../src/render/ball-styles');
  const { resolveSkin } = await import('../../../src/render/skins/registry');
  expect(scene.menuBall).toBeUndefined();
  expect(scene.hudSafeTop).toBe(30);
  expect(scene.match).toBe(player.match); expect(scene.names).toEqual(doc.names);
  expect(scene.decor.clouds).toBe(scenery.clouds);
  expect(scene.decor.glitter).toBe(scenery.glitter);
  expect(scene.decor.sandTex).toBe(scenery.sandTex);
  expect(scene.faces).toEqual(player.faces.map(f => f.kind)); expect(doc.ballBySide).toBeUndefined(); expect(doc.ballStyle).toBe(2); expect(scene.ballStyle).toBe(BALL_STYLES['ball:beach']);   // old replay: ball saved as index
  expect(scene.skins).toEqual(doc.skins.map(resolveSkin)); expect(scene.hud).toBe(player.hud);
  player.doc!.ballBySide = ['ball:earth', 'ball:swirl'];
  for (const server of [0, 1] as const) { player.match.server = server; expect(frame.buildScene().ballStyle).toBe(BALL_STYLES[server === 0 ? 'ball:earth' : 'ball:swirl']); }
  expect(forbidden).not.toHaveBeenCalled(); expect(sample).not.toHaveBeenCalled(); expect(sound).toHaveBeenCalled();
  expect(calls.some(c => c.method === 'fillText' && String(c.args[0]).includes('Sunny'))).toBe(true);
  expect(calls.some(c => c.method === 'translate' && c.args[0] === player.match.ball.x && c.args[1] === player.match.ball.y)).toBe(true);
  expect({ match: app.session.match, stats: app.session.stats, profile: app.session.profile, streaks: app.session.streaks }).toEqual(before);
});


it('1095 the replay view passes the recorded countries to the HUD scene; older replays pass none', async () => {
  const { ReplayPlayer } = await import('../../../src/game/replay-player');
  const { replayFixture } = await import('../../support/replay-fixture');
  const { doc } = replayFixture();
  const countriesOf = async (d: typeof doc): Promise<unknown> => {
    const player = new ReplayPlayer(); await player.load(d);
    const app = createAppState({ createFxState, rng: seededRng(1) });
    app.session.replayPlayer = player;
    const forbidden = vi.fn();
    const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => 'm-replay-viewer', input: { poll: forbidden, sample: forbidden, look: { x: 0, y: 0 } }, sinks: {} as EffectSinks, syncTiltUi: forbidden, renderGameOver: forbidden, renderOnlineOverlays: forbidden });
    return frame.buildScene().countries;
  };
  const withCountries = { ...structuredClone(doc), countries: ['DE', null] as [string | null, string | null] };
  const legacy = structuredClone(doc); delete legacy.countries;
  expect(await countriesOf(withCountries)).toEqual(['DE', null]);
  expect(await countriesOf(legacy)).toEqual([null, null]);
});

it('273 ball uses the displayed rollback server, while contacts and confirmed state cannot override it', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session;
  s.mode = 'online'; s.online.phase = 'playing'; s.ballBySide = ['ball:earth', 'ball:swirl'];
  const preview = snapshotMatch(s.match);
  s.online.runner = { preview } as typeof s.online.runner;
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  s.match.server = 0; preview.server = 1;
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:swirl']);
  preview.touches = [5, 0]; preview.ball.lastHitBy = 0;
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:swirl']);
  preview.phase = 'point'; preview.server = 0;   // 529: the award flips `server`, the ball keeps the rally server's skin
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:swirl']);
  preview.phase = 'setend'; preview.server = 1;
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:swirl']);
  s.online.phase = 'ended';
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:earth']);
});


it('273/529 an actual opponent collision preserves serving equipment through the award, until the respawn', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session, m = s.match;
  s.mode = '2p'; s.ballBySide = ['ball:earth', 'ball:swirl']; m.server = 0; m.phase = 'play';
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  Object.assign(m.ball, { x: m.blobs[1].x, y: m.blobs[1].y - 60 });
  const cfg = matchConfig(app);
  blobBallCollision(m, 1, cfg, seededRng(1), []);
  expect(m.ball.lastHitBy).toBe(1); expect(m.stats.touches[1]).toBe(1);
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:earth']);
  pointFor(m, 1, cfg, [], 'ground');
  expect(m.phase).toBe('point'); expect(m.server).toBe(1);
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:earth']);   // 529: held until the respawn
});

it('450 home shows live equipped menu ball independently of server, purist and gimmicks', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session;
  s.match.phase = 'menu'; s.match.server = 1; s.ballBySide = ['ball:swirl', 'ball:earth'];
  s.profile = normProfile({ id: 'menu', name: 'Menu', ball: 'ball:donut', inventory: ['ball:donut', 'ball:earth'], ballEquipmentVersion: 1 }, () => 'menu')!;
  let screen: ScreenId = 'm-step1';
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => screen,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  const before = snapshotMatch(s.match), checksum = checksumMatch(s.match);
  for (const purist of [true, false]) for (const gimmicks of [true, false]) {
    s.purist = purist; s.fx.gimmicks = gimmicks;
    expect(frame.buildScene()).toMatchObject({ menuBall: { style: BALL_STYLES['ball:donut'], radius: 28, ball: { vx: 0, vy: 0, ang: 0, grounded: true } } });
  }
  s.profile.ball = 'ball:earth';
  expect(frame.buildScene()).toMatchObject({ menuBall: { style: BALL_STYLES['ball:earth'] } });
  for (screen of ['m-step2', 'm-career', 'm-onboard'] as const) expect(frame.buildScene()).not.toHaveProperty('menuBall', expect.anything());
  screen = 'm-step1'; s.match.phase = 'play';
  expect(frame.buildScene()).not.toHaveProperty('menuBall', expect.anything());
  s.match.phase = 'menu';
  expect(s.match).toEqual(before); expect(checksumMatch(s.match)).toBe(checksum);
});

it('451 locked ball previews are live and local to the wardrobe', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  s.match.phase = 'menu';
  s.profile = normProfile({ name: 'Menu', ball: 11 }, () => 'menu')!;
  let screen: ScreenId = 'm-inventory', preview: import('../../../src/data/balls').BallId | null = 'ball:donut';
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => screen, menuBallPreview: () => preview,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  const before = structuredClone(s.profile);
  expect(frame.buildScene().menuBall).toMatchObject({ style: BALL_STYLES['ball:donut'], ground: 500, ball: { x: s.match.blobs[0].x - 94, y: 472, vx: 0, vy: 0, ang: 0 } });
  expect(s.profile.inventory).not.toContain('ball:donut');
  screen = 'm-step1';
  expect(frame.buildScene().menuBall?.style).toBe(BALL_STYLES['ball:earth']);
  screen = 'm-inventory'; preview = null;
  expect(frame.buildScene().menuBall?.style).toBe(BALL_STYLES['ball:earth']);
  expect(s.profile).toEqual(before);
});

it('529 ball keeps the finished rally server skin through point, set break and over until the respawn', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session, m = s.match;
  s.mode = '2p'; s.ballBySide = ['ball:earth', 'ball:swirl']; m.server = 0; m.phase = 'play'; m.frame = 100;
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:earth']);
  const checksum = checksumMatch(m);
  pointFor(m, 1, matchConfig(app), [], 'ground');
  expect(m.server).toBe(1); expect(checksumMatch(m)).not.toBe(checksum);
  for (const phase of ['point', 'setend', 'over', 'paused'] as const) {
    m.phase = phase; m.frame++;
    expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:earth']);
  }
  m.phase = 'serve'; m.frame++;
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:swirl']);
  m.phase = 'point'; m.server = 0; m.frame++;
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:swirl']);
});

it('529 online preview and confirmed match keep the same ball skin through the handover at ended', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session, confirmed = s.match;
  s.mode = 'online'; s.online.phase = 'playing'; s.ballBySide = ['ball:earth', 'ball:swirl'];
  confirmed.server = 0; confirmed.phase = 'play'; confirmed.frame = 100;
  const preview = structuredClone(confirmed);
  s.online.runner = { preview } as typeof s.online.runner;
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  preview.frame = 110;
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:earth']);
  pointFor(preview, 1, matchConfig(app), [], 'ground');
  preview.frame = 112;
  expect(preview.server).toBe(1);
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:earth']);
  // The confirmed match lags behind (lower frame) and awards the same point.
  pointFor(confirmed, 1, matchConfig(app), [], 'ground');
  confirmed.frame = 105;
  expect(confirmed.server).toBe(1);
  s.online.phase = 'ended';
  expect(frame.buildScene().ballStyle).toBe(BALL_STYLES['ball:earth']);
});

it('529 ball server tracker: live holds regardless of frame, seekable falls back on a seek back', async () => {
  const { createBallServerTracker } = await import('../../../src/app/ball-server');
  const live = createBallServerTracker();
  expect(live({ phase: 'point', server: 1, frame: 5 })).toBe(1);   // no live frame seen yet
  expect(live({ phase: 'play', server: 0, frame: 50 })).toBe(0);
  expect(live({ phase: 'point', server: 1, frame: 10 })).toBe(0);  // lower frame, still held
  const replay = createBallServerTracker(true);
  replay({ phase: 'play', server: 0, frame: 50 });
  expect(replay({ phase: 'point', server: 1, frame: 60 })).toBe(0);
  expect(replay({ phase: 'point', server: 1, frame: 10 })).toBe(1); // seek back
});

it.each([0, 1, 2])('builds event HUD difficulty and streak from selected level %i', level => {
  const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  selectWeeklyEvent(s, weeklyEventAt(1767571200000), level);
  s.level = (level + 1) % 3;
  s.streaks[level] = { cur: 3, best: 7 };
  s.streaks[s.level] = { cur: 1, best: 2 };
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  const scene = frame.buildScene();
  expect(scene.rules.level).toBe(level);
  expect(scene.streak).toEqual({ cur: 3, best: 7 });
});

it('draws surviving decor, camera and HUD between ticks without changing their tick state', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session; s.match.phase = 'menu';
  setFit(800, 600, 1);
  setCameraTarget(s.camera, { ...s.camera.cur, zoom: 2 }, 1000);
  s.hud.scoreFx = { idx: 0, t: 10 };
  s.hud.zoomFx = { text: 'NICE!', color: '#fff', t: 4, name: 'Ada' };
  s.fxState.particles.push(
    { x: 0, y: 0, vx: 1, vy: 1, life: 1, color: '#fff' },
    { x: 10, y: 100, vx: 4, vy: -2, life: 20, color: '#fff' },
    { x: 40, y: 499, vx: 4, vy: 4, life: 20, color: '#fff', size: 3, floor: 500, sand: true },
  );
  s.fxState.confetti.push({ x: 20, y: 100, vx: 4, vy: -2, rot: 1, vr: 0.4, w: 6, h: 3, color: '#fff', life: 100 });
  s.fxState.puffs.push({ x: 50, t: 4 }); s.fxState.ripples.push({ x: 60, y: 470, t: 8 });
  const scenery = sceneryFixture();
  scenery.clouds.push({ x: 100, y: 50, s: 0.4, v: 2, a: 1, img: {} as HTMLCanvasElement });
  const frame = createFrame({ app, scenery, ctx: {} as CanvasRenderingContext2D, visibleScreen: () => 'm-inventory',
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  frame.step();
  const current = JSON.stringify(s.fxState);
  const decor = frame.buildScene(0.5).decor;
  expect(decor.particles).toHaveLength(2); // the expired first item must not become the survivor's predecessor
  expect(decor.particles[0]).toMatchObject({ x: 12, y: 99, life: 19.5 });
  expect(decor.particles[1]).toMatchObject({ x: 42, y: 499.5 });
  expect(decor.confetti[0]).toMatchObject({ x: 22, y: 99, rot: 1.2, life: 99.5 });
  expect(decor.puffs[0].t).toBe(4.5); expect(decor.ripples[0].t).toBe(8.5);
  expect(decor.clouds[0].x).toBe(101);
  expect(frame.buildScene(0.5).hud).toMatchObject({ scoreFx: { t: 9.5 }, zoomFx: { t: 4.5 } });
  expect(s.hud).toMatchObject({ scoreFx: { t: 9 }, zoomFx: { t: 5 } });
  const camera = { ...s.camera.cur };
  frame.draw(0, false); expect(liveView.s).toBe(1);
  frame.draw(0.5, false); expect(liveView.s).toBeCloseTo((1 + camera.zoom) / 2);
  frame.draw(1, false); expect(liveView.s).toBe(camera.zoom);
  expect(s.camera.cur).toEqual(camera);
  setCameraTarget(s.camera, { ...camera, zoom: 1 }, 0);
  frame.draw(0, false); expect(liveView.s).toBe(1); // navigation/resize jumps never smear
  const firstView = frame.buildScene(0.25);
  const pieces = firstView.decor.particles, piece = pieces[0], cosmetic = firstView.match.blobs[0].cos;
  const nextView = frame.buildScene(0.75);
  expect(nextView.decor).toBe(firstView.decor);
  expect(nextView.decor.particles).toBe(pieces); expect(nextView.decor.particles[0]).toBe(piece);
  expect(nextView.match.blobs[0].cos).toBe(cosmetic);
  expect(JSON.stringify(s.fxState)).toBe(current);
  const born = { x: 200, y: 120, vx: 1, vy: -1, life: 20, color: '#fff' };
  s.fxState.particles.push(born);
  expect(frame.buildScene(0).decor.particles.at(-1)).toBe(born);
  const frozen = frame.buildScene(1);
  expect(frozen.match).toBe(s.match); expect(frozen.hud).toBe(s.hud);
  expect(frozen.decor.particles).toBe(s.fxState.particles); expect(frozen.decor.clouds).toBe(scenery.clouds);
  s.hud.zoomFx = { text: 'Next', color: '#fff', t: 10 };
  frame.step();
  expect(frame.buildScene(0.5).hud.zoomFx).toMatchObject({ text: 'Next', t: 10.5 });
  expect(frame.buildScene(0.5).hud.zoomFx).not.toHaveProperty('name');
});

it('polls only replay menu actions and stops advancing if a menu action closes the player', async () => {
  const { ReplayPlayer } = await import('../../../src/game/replay-player');
  const { replayFixture } = await import('../../support/replay-fixture');
  const player = new ReplayPlayer(); await player.load(replayFixture().doc);
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.replayPlayer = player;
  const before = structuredClone(app.session.match);
  let close = false;
  const liveInput = vi.fn(), advance = vi.spyOn(player, 'advance');
  const pollReplayMenu = vi.fn(() => { if (close) { player.dispose(); app.session.replayPlayer = null; } });
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D,
    visibleScreen: () => 'm-replay-viewer', pollReplayMenu,
    input: { poll: liveInput, sample: () => { liveInput(); return [IDLE, IDLE]; }, look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi: liveInput, renderGameOver() {}, renderOnlineOverlays() {},
  });
  frame.step();
  expect(pollReplayMenu).toHaveBeenCalledOnce();
  expect(advance).toHaveBeenCalledOnce();
  close = true; frame.step();
  expect(pollReplayMenu).toHaveBeenCalledTimes(2);
  expect(advance).toHaveBeenCalledOnce();
  expect(liveInput).not.toHaveBeenCalled();
  expect(app.session.match).toEqual(before);
});


it.each(['m-quests-screen', 'm-stats', 'm-profile', 'm-replays', 'm-news', 'm-settings'] as const)('%s keeps the centred home figure and hides the court net', screen => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.match.phase = 'menu';
  const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => screen,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  const scene = frame.buildScene();
  expect(scene.lobby).toBe(true);
  expect(scene.match.blobs[0].x).toBe(400);
  expect(app.session.match.blobs[0].x).toBe(200);
});

describe('2800 the beach behind the menus and the wardrobe', () => {
  const home = { width: 800, height: 600, camera: { x: 400, y: 512, zoom: 1.5, ax: .5, ay: .8 } };
  function menuFrame() {
    let screen: ScreenId | null = 'm-step1';
    const app = createAppState({ createFxState, rng: seededRng(1) });
    app.session.match.phase = 'menu';
    const sceneryView: { current?: Scene['backdrop'] } = {};
    const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => screen, homeView: () => home, sceneryView,
      input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
      sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
    });
    const paint = vi.spyOn(draw, 'drawFrame').mockImplementation(() => {});
    setFit(800, 600, 1);
    return { app, sceneryView, open(next: ScreenId | null, camera = home.camera): Scene {
      screen = next; setCameraTarget(app.session.camera, camera, 0); frame.draw(1);
      return paint.mock.lastCall![1];
    } };
  }
  const wardrobe = { x: 165, y: 427, zoom: 3, ax: .25, ay: .5 };
  beforeAll(loadArenaArt);
  beforeEach(() => settleHomeArena(true));

  it('Play keeps the home scene: same beach stage, same time of day, no net', () => {
    const m = menuFrame(), start = m.open('m-step1');
    m.app.session.daytime = 'night';
    const play = m.open('m-sub'), back = m.open('m-step1');
    expect(play.arena).toMatchObject({ id: 'beach', identity: start.arena!.identity });
    expect([play.lobby, play.noNet]).toEqual([true, true]);
    expect([play.daytime, back.daytime]).toEqual(['night', 'night']);
  });
  it('the wardrobe paints the beach at the home size, on the ground line of its own camera, without the net', () => {
    const scene = menuFrame().open('m-inventory', wardrobe);
    expect(scene.arena?.id).toBe('beach');
    expect([scene.lobby, scene.noNet]).toEqual([false, true]);
    const b = scene.backdrop!, v = scene.view;
    expect(b.s).toBeCloseTo(1.5);
    expect(b.x1 - b.x0).toBeCloseTo(800 / 1.5);
    expect(b.oy + b.s * 500).toBeCloseTo(v.oy + v.s * 500);
  });
  it('hands the view it painted the scenery in to the taps, and clears it when the camera paints it again', () => {
    const m = menuFrame(), scene = m.open('m-inventory', wardrobe);
    expect(m.sceneryView.current).toBe(scene.backdrop); expect(scene.backdrop).toBeDefined();
    m.open('m-step1');
    expect(m.sceneryView.current).toBeUndefined();
  });
  it('the resting home and Play need no second view', () => {
    const m = menuFrame();
    expect(m.open('m-step1').backdrop).toBeUndefined();
    expect(m.open('m-sub').backdrop).toBeUndefined();
  });
  it.each(['m-sub', 'm-step2', 'm-tour', 'm-career', 'm-onboard'] as const)('%s shows the home beach alone: no wobble, ball, net, flag poles or side strips', id => {
    const m = menuFrame(), start = m.open('m-step1'), scene = m.open(id);
    expect(start).toMatchObject({ noFigures: false, noBounds: false });
    expect(scene.arena).toMatchObject({ id: 'beach', identity: start.arena!.identity });
    expect(scene).toMatchObject({ noFigures: true, noNet: true, noBounds: true });
    expect([scene.menuBall, scene.backdrop]).toEqual([undefined, undefined]);
  });
  it('the wardrobe keeps its wobble and ball, without the flag poles and side strips', () => {
    expect(menuFrame().open('m-inventory', wardrobe)).toMatchObject({ noFigures: false, noBounds: true });
  });
  it('the tournament board keeps the home view of the beach, though its own camera is the court', () => {
    const m = menuFrame(), start = m.open('m-step1'), { s, ox, oy } = start.view;
    m.app.session.match.phase = 'tourney';
    const scene = m.open(null, { x: 500, y: 300, zoom: 1, ax: .5, ay: .5 });
    expect(scene.arena).toMatchObject({ id: 'beach', identity: 'home' });
    expect(scene).toMatchObject({ noFigures: true, noNet: true, noBounds: true });
    expect(scene.view.s).not.toBeCloseTo(s);
    expect(scene.backdrop).toMatchObject({ s, ox, oy });
  });
  it('the match behind the welcome card plays on the home-sized beach, with its net and players but no court bounds', () => {
    const m = menuFrame();
    m.app.session.attract = { prevMode: 'bot' };
    m.app.session.match.phase = 'play';
    const scene = m.open('m-onboard', { x: 500, y: 300, zoom: 1, ax: .5, ay: .5 });
    expect(scene.arena).toMatchObject({ id: 'beach', identity: 'home' });
    expect(scene).toMatchObject({ noFigures: false, noNet: false, noBounds: true });
    const b = scene.backdrop!, v = scene.view;
    expect(b.s).toBeCloseTo(1.5);
    expect(b.oy + b.s * 500).toBeCloseTo(v.oy + v.s * 500);   // the players stand on the painted sand
  });
  it('the welcome match keeps the old scenery when the art came late', () => {
    const m = menuFrame();
    m.app.session.attract = { prevMode: 'bot' };
    m.app.session.match.phase = 'play';
    m.open('m-onboard'); settleHomeArena(false);
    expect(m.open('m-onboard').arena).toBeUndefined();
    m.app.session.attract = null; m.app.session.match.phase = 'menu';
    expect(m.open('m-onboard').arena).toBeUndefined();   // the form follows on the same screen
  });
  it('a screen opened while the art is held keeps the old scenery, still without the net', () => {
    const m = menuFrame();
    m.open('m-step1');
    settleHomeArena(false);
    const scene = m.open('m-step1');
    expect([scene.arena, scene.backdrop, scene.noNet]).toEqual([undefined, undefined, true]);
    expect(m.open('m-sub').arena?.id).toBe('beach');   // the next screen may show it: the art is here
  });
});

it('2301 squashes a confirmed wall contact outside the simulation', () => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session; s.match.phase = 'play';
  Object.assign(s.match.ball, { x: s.ballR + 1, y: 120, vx: -18, vy: 0 });
  const sinks = new Proxy({ hud: s.hud, faces: s.faces }, { get(target, prop) { return Reflect.get(target, prop) ?? (() => {}); } }) as unknown as EffectSinks;
  const frame = createFrame({ app, scenery: sceneryFixture(), rng: seededRng(2), ctx: {} as CanvasRenderingContext2D,
    visibleScreen: () => null, input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  frame.step();
  const motion = (frame.buildScene() as Scene & { ballDeformation?: { normalScale: number } }).ballDeformation;
  expect(motion?.normalScale).toBeLessThan(1);
  expect(s.match.ball).not.toHaveProperty('normalScale');
});

function impactFrameFixture() {
  const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  let reduced = false;
  const sinks = new Proxy({ hud: s.hud, faces: s.faces }, { get(target, prop) { return Reflect.get(target, prop) ?? (() => {}); } }) as unknown as EffectSinks;
  const frame = createFrame({ app, scenery: sceneryFixture(), rng: seededRng(2), ctx: {} as CanvasRenderingContext2D,
    reducedMotion: () => reduced, visibleScreen: () => null,
    input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
    sinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  });
  return { app, s, frame, reduce: () => { reduced = true; } };
}
it('2301 resets impact on match identity and source timeline discontinuities', () => {
  const { s, frame } = impactFrameFixture();
  s.match.phase = 'play'; Object.assign(s.match.ball, { x: s.ballR + 1, y: 120, vx: -18, vy: 0 });
  frame.step(); expect(frame.buildScene().ballDeformation!.normalScale).toBeLessThan(1);
  s.match.phase = 'paused'; s.matchIdentity++;
  frame.step(); expect(frame.buildScene().ballDeformation!.normalScale).toBe(1);
  s.match.phase = 'play'; Object.assign(s.match.ball, { x: s.ballR + 1, y: 120, vx: -18, vy: 0 });
  frame.step(); expect(frame.buildScene().ballDeformation!.normalScale).toBeLessThan(1);
  s.match.phase = 'paused'; s.match.frame -= 5;
  frame.step(); expect(frame.buildScene().ballDeformation!.normalScale).toBe(1);
});
it.each(['point', 'setend', 'over'] as const)('2301 observes silent ground and wall bounces during %s', phase => {
  const { s, frame } = impactFrameFixture();
  s.match.phase = phase; s.match.timer = 100; s.match.autoRestart = 100;
  Object.assign(s.match.ball, { x: s.ballR + 1, y: 500 - s.ballR - 1, vx: -18, vy: 8 });
  frame.step(); expect(frame.buildScene().ballDeformation!.normalScale).toBeLessThan(1);
  expect(s.match.ball.vx).toBeGreaterThan(0); expect(s.match.ball.vy).toBeLessThan(0);
});
it('2303 disables shake immediately with reduced motion and retains area-preserving ball squash', async () => {
  const session = await import('../../../src/game/session');
  vi.spyOn(session, 'tickGame').mockImplementation((app, deps) => {
    app.session.match.frame++; app.session.match.ball.vx = 24;
    deps.sinks.onBallContact?.({ kind: 'hit', idx: 0, smash: true, x: 200, y: 200 });
  });
  const { s, frame, reduce } = impactFrameFixture(); s.match.phase = 'play';
  frame.step(); expect(frame.buildScene().impactShake!.x).toBe(3);
  const before = checksumMatch(s.match); reduce();
  expect(frame.buildScene().impactShake).toEqual({ x: 0, y: 0 });
  expect(frame.buildScene().ballDeformation!.normalScale).toBe(.8); expect(checksumMatch(s.match)).toBe(before);
});
async function smashFixture() {
  const session = await import('../../../src/game/session');
  vi.spyOn(session, 'tickGame').mockImplementation((app, deps) => {
    app.session.match.frame++; app.session.match.ball.vx = 24;
    deps.sinks.onBallContact?.({ kind: 'hit', idx: 0, smash: true, x: 200, y: 200 });
  });
  const fixture = impactFrameFixture(); fixture.s.match.phase = 'play';
  return fixture;
}
it('2409 the shake switch off keeps the view still and leaves squash and the match as they are', async () => {
  const { s, frame } = await smashFixture(); s.fx.screenShake = false;
  frame.step();
  const before = checksumMatch(s.match);
  expect(frame.buildScene().impactShake).toEqual({ x: 0, y: 0 });
  expect(frame.buildScene().ballDeformation!.normalScale).toBe(.8);
  expect(checksumMatch(s.match)).toBe(before);
  s.fx.screenShake = true;   // same contact, switched on again: the shake is the 2303 value
  expect(frame.buildScene().impactShake!.x).toBe(3);
  expect(frame.buildScene().ballDeformation!.normalScale).toBe(.8);
});
it('2409 reduced motion still stops the shake with the switch on', async () => {
  const { s, frame, reduce } = await smashFixture(); s.fx.screenShake = true;
  frame.step(); expect(frame.buildScene().impactShake!.x).toBe(3);
  reduce();
  expect(frame.buildScene().impactShake).toEqual({ x: 0, y: 0 });
});
it.each([true, false])('2409 a replay smash shakes the view only with the switch on (%s)', async on => {
  const { ReplayPlayer } = await import('../../../src/game/replay-player');
  const { replayFixture } = await import('../../support/replay-fixture');
  const player = new ReplayPlayer(); await player.load(replayFixture().doc);
  vi.spyOn(player, 'advance').mockImplementation(events => {
    player.match.frame++; player.match.ball.vx = 24;
    events?.([{ kind: 'hit', idx: 0, smash: true, x: 200, y: 200 }]);
  });
  const { app, s, frame } = impactFrameFixture(); app.session.replayPlayer = player; s.fx.screenShake = on;
  frame.step();
  expect(frame.buildScene().impactShake!.x).toBe(on ? 3 : 0);
});

it('2301 and 2303 observe online confirmed contacts without creating speculative contacts on rollback', async () => {
  const session = await import('../../../src/game/session');
  let confirmedContact = true, corrections = 0;
  vi.spyOn(session, 'tickGame').mockImplementation((app, deps) => {
    app.session.match.frame++;
    if (confirmedContact) deps.sinks.onBallContact?.({ kind: 'hit', idx: 0, smash: true, x: 200, y: 200 });
  });
  const { s, frame } = impactFrameFixture(); s.mode = 'online'; s.online.phase = 'playing'; s.match.phase = 'play'; s.match.ball.vx = 24;
  const preview = structuredClone(s.match);
  s.online.runner = { preview, netStats: () => ({ corrections }) } as typeof s.online.runner;
  frame.step(); expect(frame.buildScene().impactShake!.x).toBe(3);
  confirmedContact = false; corrections++; preview.frame -= 30; preview.ball.vx = 100;
  frame.step();
  expect(Math.abs(frame.buildScene().impactShake!.x)).toBeLessThan(3);
  expect(frame.buildScene().ballDeformation!.normalScale).toBeGreaterThan(.8);
});

it('2302 quitting a paused match shows the menu figure and the wardrobe preview at rest', () => {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  const s = app.session;
  s.match.phase = 'play';
  let screen: ScreenId | null = null;
  const run = { ...IDLE, right: true };
  const deps = {
    app, rng, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => screen,
    input: { poll() {}, sample: () => [run, run] as const, look: { x: 0, y: 0 } },
    sinks: new Proxy({ hud: s.hud, faces: s.faces }, { get(target, prop) { return Reflect.get(target, prop) ?? (() => {}); } }) as unknown as EffectSinks,
    syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  };
  const frame = createFrame(deps);
  const bent = () => (frame.buildScene().swing ?? []).some(w => Math.abs(w.a) > 1e-3 || Math.abs(w.b) > 1e-3);
  for (let i = 0; i < 8; i++) frame.step();
  expect(bent(), 'running bends the loose parts').toBe(true);
  s.pausedFrom = s.match.phase; s.match.phase = 'paused';
  frame.step();
  expect(bent(), 'a pause holds the pose').toBe(true);
  toMainMenu(app, { rng, openMenu() {} });
  frame.step();
  for (const shown of ['m-step1', 'm-inventory'] as const) {
    screen = shown;
    expect(bent(), `${shown}: the figure draws its rest pose`).toBe(false);
  }
});

describe('2943 the figure of the arena', () => {
  it('follows the match, starts afresh in a rematch and rests in a replay', async () => {
    const { ReplayPlayer } = await import('../../../src/game/replay-player');
    const { replayFixture } = await import('../../support/replay-fixture');
    const { app, frame } = impactFrameFixture(), s = app.session;
    s.arena = 'moon'; s.fx.gimmicks = true; s.match.phase = 'play'; s.match.score = [5, 3];
    const shown = () => frame.buildScene().decor.extra;
    frame.step();
    expect(shown()).toMatchObject({ id: 'flower', match: s.matchIdentity, step: 2 });
    s.matchIdentity++; s.match.score = [0, 0];
    frame.step();
    expect(shown()).toMatchObject({ match: s.matchIdentity, step: 0 });
    s.arena = 'jungle'; s.match.score = [1, 0]; s.match.server = 1; s.match.blobs[1].color = '#ff7a1a';
    frame.step();
    expect(shown()).toMatchObject({ id: 'chameleon', to: '#ff7a1a' });
    s.arena = 'snow'; frame.step();
    s.match.phase = 'setend'; s.match.setScores = [[15, 3], [4, 15]]; frame.step();
    expect(shown()).toMatchObject({ id: 'cuckoo', call: 0, calls: 2 });
    s.arena = 'canyon'; s.match.phase = 'play'; s.match.stats.smashes = [1, 2]; frame.step();
    expect(shown()).toMatchObject({ id: 'dogs', smashes: 3, turn: -1 });
    const player = new ReplayPlayer(); await player.load(replayFixture().doc);
    s.replayPlayer = player;
    frame.step();
    expect(shown()).toBeNull();
  });
});

describe('the theme week in Lantern Lake (#2950)', () => {
  beforeAll(loadArenaArt);
  /** The frame on a day with these seasons on this device; `week()` is the week the lake is painted with. */
  function lake(today: readonly SeasonId[]) {
    const app = createAppState({ createFxState, rng: seededRng(1) }), day = { seasons: today };
    const frame = createFrame({ app, scenery: sceneryFixture(), ctx: {} as CanvasRenderingContext2D, visibleScreen: () => null, seasons: () => day.seasons,
      input: { poll() {}, sample: () => [IDLE, IDLE], look: { x: 0, y: 0 } },
      sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
    });
    const paint = vi.spyOn(draw, 'drawFrame').mockImplementation(() => {});
    app.session.match.phase = 'play'; app.session.arena = 'lake'; setFit(800, 600, 1);
    const week = () => { paint.mockClear(); frame.draw(1); const { arena } = paint.mock.lastCall![1]; expect(arena?.id).toBe('lake'); return arena?.week; };
    const play = async (seasons: SeasonId[] | null) => {
      const { ReplayPlayer } = await import('../../../src/game/replay-player');
      const { replayFixture } = await import('../../support/replay-fixture');
      const player = new ReplayPlayer(), doc = replayFixture().doc;
      await player.load({ ...doc, rules: { ...doc.rules, custom: { ...CUSTOM_DEFAULT, on: true, arena: 6 } }, scenery: seasons ? { arena: 'lake', daytime: 'noon', seasons } : undefined });
      app.session.replayPlayer = player;
    };
    return { app, day, week, play };
  }
  it('decorates a live match in the week and leaves it plain on a normal day', () => {
    const f = lake(['weekFairy']);
    expect(f.week()).toBe('weekFairy');
    f.day.seasons = []; expect(f.week()).toBeUndefined();
  });
  it('shows a replay as it was played: an old one stays plain in the week, one from the week keeps its flags later', async () => {
    const inWeek = lake(['weekFairy']);
    await inWeek.play(null); expect(inWeek.week()).toBeUndefined();
    await inWeek.play([]); expect(inWeek.week()).toBeUndefined();
    const later = lake([]);
    await later.play(['weekFairy']); expect(later.week()).toBe('weekFairy');
  });
  it.each([[['weekFairy'], [], 'weekFairy'], [[], ['weekFairy'], undefined]] as const)('shows a watched match with the seasons of its host (%j), not of the viewer (%j)', (host, viewer, shown) => {
    const f = lake(viewer), look = { name: 'A', country: 'DE', color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'standard' };
    const rules = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true, arena: 6 } };
    const doc = watchedMatchDoc({ seed: 1, sim: 1, rules, daytime: 'noon', seasons: [...host], looks: [look, look] } as never, 'w')!;
    expect(doc.scenery!.seasons).toEqual(host);
    const { match, faces, hud } = f.app.session;
    f.app.session.replayPlayer = { doc, match, faces, hud, daytime: 'noon', live: true } as never;
    expect(f.week()).toBe(shown);
  });
});
