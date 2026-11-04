import { describe, expect, it, vi } from 'vitest';
import { createSceneInteraction, createWardrobeCamera } from '../../../src/app/scene-interaction';
import { createCameraState, stepCamera } from '../../../src/game/camera';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { NET_X, NET_TOP } from '../../../src/config/constants';
import type { Daytime } from '../../../src/data/daytime';

const mk = (over: { profile?: object | null; menuOpen?: boolean; phase?: string } = {}) => {
  const secret = vi.fn();
  const s = createSceneInteraction({
    view: { ox: 0, oy: 0, s: 1, y0: 0 }, fx: { sun: false } as never, fxState: createFxState(), rng: seededRng(1),
    session: { profile: (over.profile === undefined ? {} : over.profile) as never, ballR: 20, daytime: 'noon', purist: false },
    match: { phase: over.phase ?? 'rally', ball: { x: 100, y: 100 } }, blobs: [], gimmicks: [], clouds: [],
    menuOpen: () => over.menuOpen ?? false, secret,
  });
  return { s, secret };
};

describe('sceneClick', () => {
  it('tracks the visible noon sun live for secrets and effects over dusk and night', () => {
    const fxState = createFxState(), secret = vi.fn();
    const session = { profile: {} as never, ballR: 20, daytime: 'dusk' as Daytime, purist: true };
    const scene = createSceneInteraction({
      view: { ox: 10, oy: 20, s: 2, y0: -100 }, fx: { sun: true } as never, fxState, rng: seededRng(1), session,
      match: { phase: 'play', ball: { x: 100, y: 100 } }, blobs: [], gimmicks: [], clouds: [], menuOpen: () => false, secret,
    });
    // Noon sun is at world (660, 25) with this camera; dusk sun remains down at (690, 420).
    scene.sceneClick(1330, 70);
    expect(secret).toHaveBeenCalledWith('sun');
    for (const daytime of ['dusk', 'night'] as const) {
      session.daytime = daytime; fxState.sunFlash = 0;
      secret.mockClear(); scene.sceneClick(1330, 70);
      expect(secret).toHaveBeenCalledWith('sun');
      scene.sceneFxAt(1330, 70, false);
      expect(fxState.sunFlash).toBe(30);
    }
    session.purist = false; fxState.sunFlash = 0;
    scene.sceneFxAt(1330, 70, false);
    expect(fxState.sunFlash).toBe(0);
    session.daytime = 'dusk'; secret.mockClear();
    scene.sceneClick(1390, 860);
    expect(secret).toHaveBeenCalledWith('sun');
    scene.sceneFxAt(1390, 860, false);
    expect(fxState.sunFlash).toBe(30);
  });
  it('Klick auf den Netzmast zählt das Geheimnis "post"', () => {
    const { s, secret } = mk();
    s.sceneClick(NET_X, NET_TOP + 20);
    expect(secret).toHaveBeenCalledWith('post');
  });
  it('toter Ball zählt als "deadball"', () => {
    const { s, secret } = mk({ phase: 'point' });
    s.sceneClick(100, 100);
    expect(secret).toHaveBeenCalledWith('deadball');
  });
  it.each([
    ['ohne Profil', { profile: null }, NET_X],
    ['bei offenem Menü', { menuOpen: true }, NET_X],
    ['ohne Treffer', {}, 5],
  ])('%s passiert nichts', (_n, o, x) => {
    const { s, secret } = mk(o);
    s.sceneClick(x, NET_TOP + 20);
    expect(secret).not.toHaveBeenCalled();
  });
});

describe('WardrobeCamera', () => {
  const mkCam = (portrait: boolean, reduced: boolean) => {
    const camera = createCameraState();
    return { camera, w: createWardrobeCamera({ camera, blobX: () => 200, isPortrait: () => portrait, isCompact: () => portrait, reducedMotion: () => reduced }) };
  };
  it('focus(true) zoomt auf den Kopf, ohne Bewegungsreduktion als Tween', () => {
    const { camera, w } = mkCam(false, false);
    w.focus(true);
    expect(camera.to.zoom).toBeGreaterThan(1);
    expect(camera.dur).toBeGreaterThan(0);
    expect(camera.to.ay, 'desktop keeps its original head close-up').toBe(0.36);
  });
  it('mit reduzierter Bewegung springt die Kamera sofort', () => {
    const { camera, w } = mkCam(false, true);
    w.focus(true);
    expect(camera.dur).toBe(0);
    expect(camera.cur.zoom).toBeGreaterThan(1);
  });
  it('focus(false) kehrt zu Zoom 1 zurück', () => {
    const { camera, w } = mkCam(false, true);
    w.focus(true); w.focus(false);
    expect(camera.cur.zoom).toBe(1);
  });
  it('Body exposes the lower silhouette and repeated focus does not restart its transition', () => {
    const { camera, w } = mkCam(false, false);
    w.focus(true);
    stepCamera(camera, 350);
    const head = { ...camera.cur };
    w.focus(true, 'body');
    expect(camera.to.y).toBeGreaterThan(head.y);
    expect(camera.to.zoom).toBeLessThan(head.zoom);
    stepCamera(camera, 150);
    const middle = { ...camera.cur };
    w.focus(true, 'body');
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
    w.focus(true, 'body');
    stepCamera(camera, 100);
    portrait = true;
    w.reorient();
    stepCamera(camera, 250);
    expect(camera.cur).toEqual(camera.to);
    expect(camera.cur).toMatchObject({ x: 200, y: 452, zoom: 3.3, ax: 0.5, ay: 0.29 });
    portrait = false;
    w.reorient();
    expect(camera.cur).toMatchObject({ y: 452, zoom: 3.3, ax: 0.28, ay: 0.52 });
    w.focus(true);
    stepCamera(camera, 350);
    expect(camera.cur).toMatchObject({ y: 407, zoom: 5.5 });
  });

  it('only compact landscape reserves headline space and resize restores desktop framing', () => {
    const camera = createCameraState();
    let compact = true;
    const w = createWardrobeCamera({ camera, blobX: () => 200, isPortrait: () => false, isCompact: () => compact, reducedMotion: () => true });
    w.focus(true);
    expect(camera.cur.ay).toBe(0.48);
    compact = false;
    w.reorient();
    expect(camera.cur.ay).toBe(0.36);
    w.focus(true, 'body');
    expect(camera.cur).toMatchObject({ y: 452, zoom: 3.3, ay: 0.52 });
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
      fx: { gimmicks: true, particles: false, sea: true, sun: false, clouds: false, shadows: false, fps: false },
      fxState, rng: seededRng(9), session: { profile: null, ballR: 20, daytime: 'noon', purist: false },
      match: { phase: 'menu', ball: { x: 50, y: 50 } }, blobs: [], gimmicks: fxState.gimmicks,
      clouds: [], menuOpen: () => true, secret,
    });
    // Independently evaluated B(.5) for (590,130), (500,310), (400,438).
    const cx = view.ox + 497.5 * view.s + 9, cy = view.oy + 297 * view.s;
    scene.sceneFxAt(cx, cy, true, 'mouse');
    expect(kite).not.toHaveProperty('cut');
    scene.sceneFxAt(cx, cy, true, 'touch');
    expect(kite).toHaveProperty('cut');
    expect(secret).not.toHaveBeenCalled();
    setFit(800, 600, 1);
  });
});
