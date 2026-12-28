import { describe, expect, it, vi } from 'vitest';
import { createSceneInteraction, createWardrobeCamera } from '../../../src/app/scene-interaction';
import { createCameraState, stepCamera, wardrobeTarget } from '../../../src/game/camera';
import { extraAtRest } from '../../../src/config/arena-extras';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { GROUND, NET_X, NET_TOP, SEA_BOTTOM } from '../../../src/config/constants';
import type { Gimmick } from '../../../src/config/gimmick-state';
import type { Daytime } from '../../../src/data/daytime';
import { catPurr, postKnock, sandCrunch, splash } from '../../../src/audio/sfx';
import { hitTestBlob, hitTestMenuBall, hitTestSun, sceneHits } from '../../../src/fx/scene';

vi.mock('../../../src/audio/sfx', async importOriginal => ({
  ...await importOriginal<typeof import('../../../src/audio/sfx')>(),
  catPurr: vi.fn(), flagFlap: vi.fn(), postKnock: vi.fn(), sandCrunch: vi.fn(), splash: vi.fn(),
}));
vi.mock('../../../src/fx/scene', async importOriginal => {
  const scene = await importOriginal<typeof import('../../../src/fx/scene')>();
  return { ...scene, sceneHits: vi.fn(scene.sceneHits), hitTestSun: vi.fn(scene.hitTestSun), hitTestMenuBall: vi.fn(scene.hitTestMenuBall), hitTestBlob: vi.fn(scene.hitTestBlob) };
});

const sceneHitsOf = () => vi.mocked(sceneHits).mock.results.at(-1)!.value as ReturnType<typeof sceneHits>;
const mk = (over: { profile?: object | null; menuOpen?: boolean; phase?: string; postVisible?: boolean } = {}) => {
  const secret = vi.fn();
  const s = createSceneInteraction({
    view: { ox: 0, oy: 0, s: 1, y0: 0 }, fx: { sun: false } as never, fxState: createFxState(), rng: seededRng(1),
    session: { profile: (over.profile === undefined ? {} : over.profile) as never, ballR: 20, daytime: 'noon', purist: false },
    match: { phase: over.phase ?? 'rally', ball: { x: 100, y: 100 } }, blobs: [], clouds: [],
    menuOpen: () => over.menuOpen ?? false, secret,
    postVisible: () => over.postVisible ?? true,
  });
  return { s, secret };
};

describe('sceneClick', () => {
  it('2800 a hidden wobble does not swallow the tap, and a hidden flag does not flap', () => {
    const click = (hidden: boolean, x: number, y: number) => {
      const fxState = createFxState();
      createSceneInteraction({
        view: { ox: 0, oy: 0, s: 1, y0: 0 }, fx: { sun: false, particles: true } as never, fxState, rng: seededRng(1),
        session: { profile: null, ballR: 20, daytime: 'noon', purist: false }, match: { phase: 'menu', ball: { x: 800, y: 100 } },
        blobs: [{ x: 300, y: GROUND }], clouds: [], menuOpen: () => true, secret() {}, postVisible: () => false,
        figuresVisible: () => !hidden, boundsVisible: () => !hidden,
      }).sceneClick(x, y, { ground: true, menu: true });
      return { sand: fxState.particles.length + fxState.puffs.length, flap: fxState.flagFlapT[0] };
    };
    expect(click(false, 300, GROUND - 10).sand).toBe(0);
    expect(click(false, 12, GROUND - 220).flap).toBe(50);
    expect(click(true, 12, GROUND - 220).flap).toBe(0);
    expect(click(true, 300, GROUND + 5).sand).toBeGreaterThan(0);
  });
  describe('2800 the scenery behind a closer camera (wardrobe at 1280x800)', () => {
    // The wobble is painted in `view`, the beach with its animals in `scenery`: both share the ground line at y 500.
    const view = { s: 3.2282, ox: -222.89, oy: -978.44, y0: 303.09, x0: 69.04, x1: 465.55, y1: 550.91 };
    const scenery = { s: 1.7531, ox: -61.23, oy: -240.89, y0: 137.41, x0: 34.93, x1: 765.07, y1: 593.74, dpr: 1 };
    const at = (v: { s: number; ox: number; oy: number }, x: number, y: number) => [v.ox + v.s * x, v.oy + v.s * y] as const;
    const wardrobe = (gimmicks: boolean) => {
      vi.mocked(splash).mockClear(); vi.mocked(sandCrunch).mockClear();
      const fxState = createFxState();
      const scene = createSceneInteraction({
        view, sceneryView: () => scenery, fx: { sun: false, sea: true, particles: true, gimmicks, clouds: false } as never, fxState, rng: seededRng(1),
        session: { profile: null, ballR: 20, daytime: 'noon', purist: false }, match: { phase: 'menu', ball: { x: 800, y: 100 } },
        blobs: [{ x: 165, y: GROUND }], clouds: [], menuOpen: () => true, secret() {}, postVisible: () => false, boundsVisible: () => false,
      });
      return { fxState, tap: ([x, y]: readonly [number, number]) => scene.sceneClick(x, y, { ground: true, menu: true }) };
    };
    it('hits an animal where it is painted, and not where the camera would put it', () => {
      const w = wardrobe(true), turtle = { type: 'turtle', x: 300, y: 540, t: 100, dir: 1, v: 1, done: false } as unknown as Gimmick;
      w.fxState.gimmicks.push(turtle);
      w.tap(at(scenery, 300, 540));
      expect(sceneHitsOf().secret).toBe('turtle');
      w.tap(at(view, 300, 540));
      expect(sceneHitsOf().secret).not.toBe('turtle');
    });
    it('splashes on the lower sea, with the rings under the finger', () => {
      const w = wardrobe(false), finger = at(scenery, 420, SEA_BOTTOM - 4);
      w.tap(finger);
      expect(splash).toHaveBeenCalledOnce(); expect(sandCrunch).not.toHaveBeenCalled();
      const ring = w.fxState.ripples[0]!, seen = at(view, ring.x, ring.y);
      expect(seen[0]).toBeCloseTo(finger[0]); expect(seen[1]).toBeCloseTo(finger[1]);
    });
    it('still takes the wobble where its own camera paints it', () => {
      const w = wardrobe(false);
      w.tap(at(view, 165, GROUND - 10));
      expect(w.fxState.particles).toEqual([]); expect(sandCrunch).not.toHaveBeenCalled(); expect(splash).not.toHaveBeenCalled();
    });
  });
  it('does not play the hidden home pole sound or count its secret (#1557 AC-1)', () => {
    vi.mocked(postKnock).mockClear();
    const { s, secret } = mk({ phase: 'menu', menuOpen: true, postVisible: false });
    s.sceneClick(NET_X, NET_TOP + 20, { ground: true });
    expect(postKnock).not.toHaveBeenCalled();
    expect(secret).not.toHaveBeenCalled();
  });
  it('reads pole visibility live for both sound and secret when the view changes (#1557 AC-2)', () => {
    vi.mocked(postKnock).mockClear();
    const view = { postVisible: false };
    const { s, secret } = mk(view);
    s.sceneClick(NET_X, NET_TOP + 20, { ground: true });
    expect(postKnock).not.toHaveBeenCalled();
    expect(secret).not.toHaveBeenCalled();

    view.postVisible = true;
    s.sceneClick(NET_X, NET_TOP + 20, { ground: true });
    expect(postKnock).toHaveBeenCalledExactlyOnceWith();
    expect(secret).toHaveBeenCalledExactlyOnceWith('post');
  });
  it('still plays a visible pole sound behind an open menu without counting a secret (#1557 AC-2)', () => {
    vi.mocked(postKnock).mockClear();
    const { s, secret } = mk({ phase: 'menu', menuOpen: true });
    s.sceneClick(NET_X, NET_TOP + 20, { ground: true });
    expect(postKnock).toHaveBeenCalledExactlyOnceWith();
    expect(secret).not.toHaveBeenCalled();
  });
  it('tracks the visible noon sun live for secrets and effects over dusk and night', () => {
    const fxState = createFxState(), secret = vi.fn();
    const session = { profile: {} as never, ballR: 20, daytime: 'dusk' as Daytime, purist: true };
    const scene = createSceneInteraction({
      view: { ox: 10, oy: 20, s: 2, y0: -100 }, fx: { sun: true } as never, fxState, rng: seededRng(1), session,
      match: { phase: 'play', ball: { x: 100, y: 100 } }, blobs: [], clouds: [], menuOpen: () => false, secret,
    });
    // Noon sun is at world (660, 25) with this camera; dusk sun remains down at (690, 420).
    scene.sceneClick(1330, 70, { ground: false });
    expect(secret).toHaveBeenCalledWith('sun');
    for (const daytime of ['dusk', 'night'] as const) {
      session.daytime = daytime; fxState.sunFlash = 0;
      secret.mockClear(); scene.sceneClick(1330, 70, { ground: false });
      expect(secret).toHaveBeenCalledWith('sun');
      expect(fxState.sunFlash).toBe(30);
    }
    session.purist = false; fxState.sunFlash = 0;
    secret.mockClear(); scene.sceneClick(1330, 70, { ground: false });
    expect(fxState.sunFlash).toBe(0);
    expect(secret).toHaveBeenCalledWith('sun');   // legacy: the secret still counts the old sun spot at night
    session.daytime = 'dusk'; secret.mockClear();
    scene.sceneClick(1390, 860, { ground: false });
    expect(secret).toHaveBeenCalledWith('sun');
    expect(fxState.sunFlash).toBe(30);
  });
  it('one click runs one scene hit test for its secret and its effect (#2225)', () => {
    vi.mocked(postKnock).mockClear();
    const { s, secret } = mk();
    vi.mocked(sceneHits).mockClear();
    s.sceneClick(NET_X, NET_TOP + 20, { ground: true });
    expect(sceneHits).toHaveBeenCalledOnce();
    expect(secret).toHaveBeenCalledExactlyOnceWith('post');
    expect(postKnock).toHaveBeenCalledExactlyOnceWith();
  });
  it('the night sun secret and the menu reroll take no extra hit test (#2225 AC-2)', () => {
    const fxState = createFxState(), secret = vi.fn(), rerollPicks = vi.fn(() => true);
    const scene = createSceneInteraction({
      view: { ox: 0, oy: 0, s: 1, y0: 0 }, fx: { sun: true } as never, fxState, rng: seededRng(1),
      session: { profile: {} as never, ballR: 20, daytime: 'night', purist: false },
      match: { phase: 'play', ball: { x: 0, y: 0 } }, blobs: [], clouds: [], menuOpen: () => false, secret,
    });
    for (const f of [sceneHits, hitTestSun, hitTestMenuBall, hitTestBlob]) vi.mocked(f).mockClear();
    scene.sceneClick(660, 110, { ground: false });
    expect(secret).toHaveBeenCalledExactlyOnceWith('sun');
    expect(fxState.sunFlash).toBe(0);
    expect(sceneHits).toHaveBeenCalledOnce(); expect(hitTestSun).not.toHaveBeenCalled();   // only inside the one pass (module-internal calls bypass the spy)
    const menu = createSceneInteraction({
      view: { ox: 0, oy: 0, s: 1, y0: 0 }, fx: { sun: false } as never, fxState: createFxState(), rng: seededRng(1),
      session: { profile: {} as never, ballR: 20, daytime: 'noon', purist: false },
      match: { phase: 'menu', ball: { x: 0, y: 0 } }, blobs: [{ x: 300, y: 400 }], clouds: [],
      menuOpen: () => true, secret, menuBallAt: () => ({ ball: { x: 100, y: 350 } }), rerollPicks,
    });
    for (const f of [sceneHits, hitTestSun, hitTestMenuBall, hitTestBlob]) vi.mocked(f).mockClear();
    menu.sceneClick(400, 400 - 31, { ground: true, menu: true });
    expect(rerollPicks).toHaveBeenCalledExactlyOnceWith(['color']);
    expect(sceneHits).toHaveBeenCalledOnce(); expect(hitTestMenuBall).not.toHaveBeenCalled(); expect(hitTestBlob).not.toHaveBeenCalled();
  });
  it('a click on the net post counts the secret "post"', () => {
    const { s, secret } = mk();
    s.sceneClick(NET_X, NET_TOP + 20, { ground: true });
    expect(secret).toHaveBeenCalledWith('post');
  });
  it('a dead ball counts as "deadball"', () => {
    const { s, secret } = mk({ phase: 'point' });
    s.sceneClick(100, 100, { ground: true });
    expect(secret).toHaveBeenCalledWith('deadball');
  });
  it.each([
    ['no profile', { profile: null }, NET_X],
    ['bei offenem Menü', { menuOpen: true }, NET_X],
    ['no hit', {}, 5],
  ])('%s does nothing', (_n, o, x) => {
    const { s, secret } = mk(o);
    s.sceneClick(x, NET_TOP + 20, { ground: true });
    expect(secret).not.toHaveBeenCalled();
  });
});

describe('WardrobeCamera', () => {
  const mkCam = (portrait: boolean, reduced: boolean) => {
    const camera = createCameraState();
    return { camera, w: createWardrobeCamera({ camera, blobX: () => 200, isPortrait: () => portrait, isCompact: () => portrait, reducedMotion: () => reduced }) };
  };
  it('focus(true) frames the full scene with a tween', () => {
    const { camera, w } = mkCam(false, false);
    w.focus(true);
    expect(camera.to.zoom).toBeGreaterThan(1);
    expect(camera.dur).toBeGreaterThan(0);
    expect(camera.to).toEqual(wardrobeTarget(false, 200));
  });
  it('with reduced motion the camera jumps at once', () => {
    const { camera, w } = mkCam(false, true);
    w.focus(true);
    expect(camera.dur).toBe(0);
    expect(camera.cur.zoom).toBeGreaterThan(1);
  });
  it('focus(false) returns to zoom 1', () => {
    const { camera, w } = mkCam(false, true);
    w.focus(true); w.focus(false);
    expect(camera.cur.zoom).toBe(1);
  });
  it('category changes preserve the same target and never restart its transition', () => {
    const { camera, w } = mkCam(false, false);
    w.focus(true);
    stepCamera(camera, 100);
    const head = { ...camera.to };
    const elapsed = camera.t;
    w.focus(true);
    expect(camera.to).toEqual(head);
    expect(camera.t).toBe(elapsed);
    stepCamera(camera, 150);
    const middle = { ...camera.cur };
    w.focus(true);
    expect(camera.cur).toEqual(middle);
    stepCamera(camera, 200);
    expect(camera.cur).toEqual(camera.to);
    const body = { ...camera.cur };
    stepCamera(camera, 1000);
    expect(camera.cur).toEqual(body);
    w.focus(true);
    stepCamera(camera, 350);
    expect(camera.cur).toEqual(head);
    w.focus(false);
    stepCamera(camera, 350);
    expect(camera.cur.zoom).toBe(1);
  });

  it.each([false, true])('rotation preserves body framing (reduced motion: %s)', reduced => {
    const camera = createCameraState();
    let portrait = false;
    const w = createWardrobeCamera({ camera, blobX: () => 200, isPortrait: () => portrait, isCompact: () => portrait, reducedMotion: () => reduced });
    w.focus(true);
    stepCamera(camera, 100);
    portrait = true;
    w.reorient();
    stepCamera(camera, 250);
    expect(camera.cur).toEqual(camera.to);
    expect(camera.cur).toEqual(wardrobeTarget(true, 200));
    portrait = false;
    w.reorient();
    expect(camera.cur).toEqual(wardrobeTarget(false, 200));
    w.focus(true);
    stepCamera(camera, 350);
    expect(camera.cur).toEqual(wardrobeTarget(false, 200));
  });

  it('resize retargets the same full-scene envelope for compact and desktop', () => {
    const camera = createCameraState();
    let compact = true;
    const w = createWardrobeCamera({ camera, blobX: () => 200, isPortrait: () => false, isCompact: () => compact, reducedMotion: () => true });
    w.focus(true);
    expect(camera.cur).toEqual(wardrobeTarget(false, 200, true));
    compact = false;
    w.reorient();
    expect(camera.cur).toEqual(wardrobeTarget(false, 200));
    w.focus(true);
    expect(camera.cur).toEqual(wardrobeTarget(false, 200));
  });

});


describe('painted kite string interaction', () => {
  it('uses touch precision in CSS pixels through the current camera transform', async () => {
    const { view, setFit, applyCamera } = await import('../../../src/render/view');
    setFit(1280, 800, 2);
    applyCamera({ x: 500, y: 280, zoom: 1.6, ax: 0.55, ay: 0.45 });
    const fxState = createFxState(), secret = vi.fn();
    const kite = { type: 'kite' as const, dir: 1, x: 590, y: 120, t: 0, v: 0.6, col: ['red', 'gold'], done: false };
    fxState.gimmicks.push(kite);
    const scene = createSceneInteraction({ view,
      fx: { gimmicks: true, particles: false, sea: true, sun: false, clouds: false, shadows: false, fps: false, screenShake: true },
      fxState, rng: seededRng(9), session: { profile: null, ballR: 20, daytime: 'noon', purist: false },
      match: { phase: 'menu', ball: { x: 50, y: 50 } }, blobs: [],
      clouds: [], menuOpen: () => true, secret,
    });
    // Independently evaluated B(.5) for (590,130), (500,310), (400,438).
    const cx = view.ox + 497.5 * view.s + 9, cy = view.oy + 297 * view.s;
    scene.sceneClick(cx, cy, { ground: true, pointerType: 'mouse' });
    expect(kite).not.toHaveProperty('cut');
    scene.sceneClick(cx, cy, { ground: true, pointerType: 'touch' });
    expect(kite).toHaveProperty('cut');
    expect(secret).not.toHaveBeenCalled();
    setFit(800, 600, 1);
  });
});

describe('menu sceneClick (#577)', () => {
  const mkMenu = (placement: { ball: { x: number; y: number }; transform?: { s: number; ox: number; oy: number } } | undefined) => {
    const rerollPicks = vi.fn(() => true);
    const s = createSceneInteraction({
      view: { ox: 0, oy: 0, s: 1, y0: 0 }, fx: { sun: false } as never, fxState: createFxState(), rng: seededRng(1),
      session: { profile: {} as never, ballR: 20, daytime: 'noon', purist: false },
      match: { phase: 'menu', ball: { x: 0, y: 0 } }, blobs: [{ x: 300, y: 400 }], clouds: [],
      menuOpen: () => true, secret: vi.fn(), menuBallAt: () => placement, rerollPicks,
    });
    return { s, rerollPicks };
  };
  it('rerolls the ball when the menu ball is hit, in the ball placement transform', () => {
    const { s, rerollPicks } = mkMenu({ ball: { x: 100, y: 350 }, transform: { s: 2, ox: 10, oy: 20 } });
    s.sceneClick(10 + 100 * 2, 20 + 350 * 2, { ground: true, menu: true });
    expect(rerollPicks).toHaveBeenCalledExactlyOnceWith(['ball']);
  });
  it('rerolls the colour when blob 0 is hit, where the home shows it: in the middle of the field (#1126)', () => {
    const { s, rerollPicks } = mkMenu({ ball: { x: 100, y: 350 } });
    s.sceneClick(400, 400 - 31, { ground: true, menu: true });
    expect(rerollPicks).toHaveBeenCalledExactlyOnceWith(['color']);
  });
  it('does not hit the sim position of blob 0 while the home draws it in the middle', () => {
    const { s, rerollPicks } = mkMenu({ ball: { x: 100, y: 350 } });
    s.sceneClick(300, 400 - 31, { ground: true, menu: true });
    expect(rerollPicks).not.toHaveBeenCalled();
  });
  it('does nothing on empty sand or when the menu shows no ball', () => {
    const a = mkMenu({ ball: { x: 100, y: 350 } }); a.s.sceneClick(700, 100, { ground: true, menu: true });
    const b = mkMenu(undefined); b.s.sceneClick(100, 350, { ground: true, menu: true });
    expect(a.rerollPicks).not.toHaveBeenCalled(); expect(b.rerollPicks).not.toHaveBeenCalled();
  });
});


describe('home scene ground occlusion (#1574)', () => {
  const fixture = (home = true, view = { ox: 30, oy: -80, s: 1.8, y0: 0 }) => {
    vi.mocked(sandCrunch).mockClear(); vi.mocked(splash).mockClear();
    const fxState = createFxState();
    const state = { home, phase: 'menu' };
    // The ball has its own stationary, smaller transform, even while the camera moves.
    const placement = { ball: { x: 290, y: 490 }, transform: { ox: 55, oy: 20, s: 0.7 } };
    const scene = createSceneInteraction({ view,
      fx: { sun: false, sea: true, particles: true, gimmicks: false, clouds: false, shadows: false, fps: false, screenShake: true },
      fxState, rng: seededRng(1), session: { profile: null, ballR: 20, daytime: 'noon', purist: false },
      match: { get phase() { return state.phase; }, ball: { x: 650, y: 490 } },
      blobs: [{ x: 200, y: 500 }, { x: 600, y: 500 }], clouds: [],
      menuOpen: () => state.phase === 'menu', secret: vi.fn(), postVisible: () => !state.home,
      menuBallAt: () => state.home ? placement : undefined,
    });
    const click = (x: number, y: number) => scene.sceneClick(view.ox + x * view.s, view.oy + y * view.s, { ground: true });
    return { scene, click, fxState, state, placement, view };
  };
  it.each([1, 1.8, 2.4])('blocks water and sand behind the drawn home wobble at camera scale %s', s => {
    const f = fixture(true, { ox: 30, oy: -80, s, y0: 0 });
    f.click(400, 445); // inside the drawn lower circle, over water
    f.click(400, 485); // same body, over sand
    expect(f.fxState.particles).toEqual([]);
    expect(f.fxState.ripples).toEqual([]);
    expect(splash).not.toHaveBeenCalled(); expect(sandCrunch).not.toHaveBeenCalled();
  });
  it('blocks the menu ball through its own transform and follows live placement', () => {
    const f = fixture();
    const clickBall = () => f.scene.sceneClick(f.placement.transform.ox + f.placement.ball.x * f.placement.transform.s,
      f.placement.transform.oy + f.placement.ball.y * f.placement.transform.s, { ground: true });
    // Put the painted ball over sand in the camera's coordinates.
    f.placement.transform.oy = f.view.oy + 490 * f.view.s - f.placement.ball.y * f.placement.transform.s;
    clickBall();
    f.placement.transform.ox += 140; f.view.s = 2.4;
    f.placement.transform.oy = f.view.oy + 450 * f.view.s - f.placement.ball.y * f.placement.transform.s;
    clickBall();
    expect(f.fxState.particles).toEqual([]); expect(f.fxState.ripples).toEqual([]);
    expect(splash).not.toHaveBeenCalled(); expect(sandCrunch).not.toHaveBeenCalled();
  });
  it('scales the ball hit halo without blocking the sand just outside it', () => {
    const f = fixture(), t = f.placement.transform;
    const x = t.ox + f.placement.ball.x * t.s, y = f.view.oy + 490 * f.view.s;
    t.oy = y - f.placement.ball.y * t.s;
    // Painted radius is 19.6 CSS px; the existing halo ends at 25.2 CSS px.
    f.scene.sceneClick(x + 19, y, { ground: true });
    expect(f.fxState.particles).toEqual([]); expect(sandCrunch).not.toHaveBeenCalled();
    f.scene.sceneClick(x + 26, y, { ground: true });
    expect(sandCrunch).toHaveBeenCalledExactlyOnceWith();
    expect(f.fxState.particles.length).toBeGreaterThan(0);
  });
  it('keeps free water, free sand and the unused match positions clickable on home', () => {
    const f = fixture();
    f.click(200, 450); // old blob position is empty on home
    expect(splash).toHaveBeenCalledExactlyOnceWith();
    expect(f.fxState.ripples).toHaveLength(2);
    f.click(650, 490); // old ball position is empty on home
    expect(sandCrunch).toHaveBeenCalledExactlyOnceWith();
    expect(f.fxState.particles.length).toBeGreaterThan(0);
  });
  it.each(['menu', 'rally', 'point'])('preserves other menus and match effects (%s), including a wardrobe camera', phase => {
    const f = fixture(false, { ox: -60, oy: 20, s: 2.5, y0: -100 }); f.state.phase = phase;
    f.click(200, 450); // normal blob still occludes in wardrobe/match view
    expect(splash).not.toHaveBeenCalled();
    f.click(420, 450); // home blob is absent; clear of the visible net post
    expect(splash).toHaveBeenCalledExactlyOnceWith();
    f.click(650, 490);
    expect(sandCrunch).toHaveBeenCalledTimes(phase === 'point' ? 0 : 1);
  });
});

describe('2943 a tap on the figure of an arena', () => {
  const extra = () => extraAtRest('cat');
  function scene(under: 'cat' | null, menuOpen = false) {
    vi.mocked(catPurr).mockClear();
    const fxState = createFxState(), secret = vi.fn(), tap = vi.fn(() => 'window');
    fxState.extra = extra();
    const s = createSceneInteraction({
      arena: () => ({ sea: false, sun: () => undefined, tap, tapExtra: () => under && { id: under, part: 0 } }) as never,
      view: { ox: 0, oy: 0, s: 1, y0: 0 }, fx: { sun: false, gimmicks: true } as never, fxState, rng: seededRng(1),
      session: { profile: {} as never, ballR: 20, daytime: 'noon', purist: false }, match: { phase: 'play', ball: { x: 700, y: 100 } },
      blobs: [], clouds: [], menuOpen: () => menuOpen, secret, postVisible: () => false, boundsVisible: () => false,
    });
    return { fxState, secret, tap, press: (figure: boolean, ground = true) => s.sceneClick(30, 120, { ground, figure }), click: () => s.sceneClick(30, 120, { ground: true, figure: true })?.() };
  }
  it('makes one sound and leaves the older target and its counter alone', () => {
    const { fxState, secret, tap, click } = scene('cat');
    expect(catPurr).not.toHaveBeenCalled();
    click();
    expect(fxState.extra!.tap).toBe(0);
    click();   // the answer to the first tap still runs
    expect(catPurr).toHaveBeenCalledTimes(1);
    expect(tap).not.toHaveBeenCalled();
    expect(secret).not.toHaveBeenCalled();
  });
  it('answers only when the press turns out to be a tap, on the ground or not', () => {
    for (const ground of [true, false]) {
      const { fxState, tap, press } = scene('cat');
      const answer = press(true, ground);
      expect(catPurr).not.toHaveBeenCalled();
      expect(fxState.extra!.tap).toBe(-1);
      answer!();
      expect(catPurr).toHaveBeenCalledTimes(1);
      expect(tap).not.toHaveBeenCalled();
    }
  });
  it('stays out of a press that steers the game, and of one with a menu open', () => {
    for (const [menuOpen, figure] of [[false, false], [true, true]] as const) {
      const { tap, press } = scene('cat', menuOpen);
      expect(press(figure)).toBeUndefined();
      expect(tap).toHaveBeenCalledTimes(1);
      expect(catPurr).not.toHaveBeenCalled();
    }
  });
  it('beside the figure is a tap on the arena, as before', () => {
    const { fxState, secret, click } = scene(null);
    click();
    expect(catPurr).not.toHaveBeenCalled();
    expect(fxState.extra!.tap).toBe(-1);
    expect(secret).toHaveBeenCalledWith('windows');
  });
});
