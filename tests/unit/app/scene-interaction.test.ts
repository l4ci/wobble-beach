import { describe, expect, it, vi } from 'vitest';
import { createSceneInteraction, createWardrobeCamera } from '../../../src/app/scene-interaction';
import { createCameraState } from '../../../src/game/camera';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { NET_X, NET_TOP } from '../../../src/config/constants';

const mk = (over: { profile?: object | null; menuOpen?: boolean; phase?: string } = {}) => {
  const secret = vi.fn();
  const s = createSceneInteraction({
    view: { ox: 0, oy: 0, s: 1, y0: 0 }, fx: { sun: false } as never, fxState: createFxState(), rng: seededRng(1),
    session: { profile: (over.profile === undefined ? {} : over.profile) as never, ballR: 20, daytime: 'noon' },
    match: { phase: over.phase ?? 'rally', ball: { x: 100, y: 100 } }, blobs: [], gimmicks: [], clouds: [],
    menuOpen: () => over.menuOpen ?? false, secret,
  });
  return { s, secret };
};

describe('sceneClick', () => {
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
    return { camera, w: createWardrobeCamera({ camera, blobX: () => 200, isPortrait: () => portrait, reducedMotion: () => reduced }) };
  };
  it('focus(true) zoomt auf den Kopf, ohne Bewegungsreduktion als Tween', () => {
    const { camera, w } = mkCam(false, false);
    w.focus(true);
    expect(camera.to.zoom).toBeGreaterThan(1);
    expect(camera.dur).toBeGreaterThan(0);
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
});
