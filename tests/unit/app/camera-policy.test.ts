import { describe, expect, it } from 'vitest';
import { ScreenRouter } from '../../../src/ui/router';
import { cameraDecision, cameraForScreen, createScreenCamera } from '../../../src/app/camera-policy';
import { createCameraState, setCameraTarget, stepCamera, wardrobeTarget } from '../../../src/game/camera';
import { createHomeCamera } from '../../../src/app/scene-interaction';
import { SCREEN_IDS, type ScreenId } from '../../../src/config/screens';

describe('screen → camera (seam: Router.onShow)', () => {
  it('profile shown mid return tween keeps the home camera before the next draw', () => {
    const st = createCameraState();
    const router = new ScreenRouter();
    router.onShow = id => cameraForScreen(st, id);
    const hosts = { 'm-step1': { hidden: false }, 'm-inventory': { hidden: true }, 'm-profile': { hidden: true } };
    for (const [id, h] of Object.entries(hosts)) router.register({ id: id as ScreenId, group: 'menu' }, h);
    setCameraTarget(st, wardrobeTarget(false, 200), 0);
    setCameraTarget(st, { x: 200, y: 407, zoom: 1, ax: 0.5, ay: 0.5 }, 350);   // Back: return tween
    stepCamera(st, 100);
    expect(st.cur.zoom).toBeGreaterThan(1);
    router.show('m-profile');
    expect(st.cur.zoom).toBeGreaterThan(1);
    router.show('m-step1');
    setCameraTarget(st, wardrobeTarget(false, 200), 0);
    router.show('m-inventory');
    expect(st.cur.zoom).toBeGreaterThan(1);   // the wardrobe keeps the zoom
  });

  it.each(['m-sub', 'm-step2', 'm-tour', 'm-career', 'm-onboard', 'm-quests-screen', 'm-stats', 'm-replays', 'm-news', 'm-settings'] as ScreenId[])('%s keeps the main menu zoom', id => {
    const st = createCameraState();
    setCameraTarget(st, wardrobeTarget(false, 200), 0);
    cameraForScreen(st, id);
    expect(st.cur.zoom).toBeGreaterThan(1);
  });
  it.each(['m-online', 'm-online-status', 'm-pause'] as ScreenId[])('%s (Spielen) zooms to the whole court', id => {
    const st = createCameraState();
    setCameraTarget(st, wardrobeTarget(false, 200), 0);
    cameraForScreen(st, id);
    expect(st.cur.zoom).toBe(1);
  });
});


// Deliberately exhaustive: adding a registry id requires a camera decision here.
const DECISIONS = {
  'm-step1': 'home', 'm-sub': 'home', 'm-step2': 'home', 'm-tour': 'home', 'm-online': 'court', 'm-online-status': 'court',
  'm-settings': 'home', 'm-admin': 'court', 'm-leaderboard': 'court', 'm-player': 'court', 'm-friends': 'court', 'm-onboard': 'home', 'm-inventory': 'keep',
  'm-credits': 'inherit', 'm-career': 'home', 'm-replays': 'home', 'm-replay-viewer': 'court', 'm-watch': 'home', 'm-watch-view': 'court', 'm-cup': 'home', 'm-ranked': 'home', 'm-zoom': 'court',
  'm-me': 'home', 'm-playtest': 'home', 'm-team': 'home', 'm-bonus-run': 'home', 'm-profile': 'home', 'm-newprofile': 'home', 'm-account': 'home', 'm-quests-screen': 'home', 'm-stats': 'home', 'm-pause': 'court', 'm-news': 'home', 'm-notfound': 'court',
  'gameover': 'court', 'online-end': 'court', 'online-pause': 'court', 'online-quick-bar': 'court', 'tour': 'court',
} satisfies Record<ScreenId, 'home' | 'court' | 'keep' | 'inherit'>;

it('pins the camera decision for every registered screen', () => {
  expect(Object.keys(DECISIONS).sort()).toEqual([...SCREEN_IDS].sort());
  for (const id of SCREEN_IDS) {
    expect(cameraDecision(id), id).toBe(DECISIONS[id]);
    const st = createCameraState();
    setCameraTarget(st, wardrobeTarget(false, 200), 0);
    cameraForScreen(st, id);
    expect(st.cur.zoom === 1, id).toBe(DECISIONS[id] === 'court');
  }
});


it('selects the same home target on direct entry and between cards without restarting a running tween', () => {
  const st = createCameraState();
  const home = createHomeCamera({ camera: st, blobX: () => 400, reducedMotion: () => false,
    layout: () => ({ width: 1280, height: 800, stage: { left: 0, top: 180, right: 1280, bottom: 620 } }),
  });
  const policy = createScreenCamera(st, home);
  for (const id of SCREEN_IDS.filter(id => DECISIONS[id] === 'home')) {
    policy.sync('m-sub', 'menu');
    policy.sync(id, 'menu');
    expect(st.to, id).toEqual(home.target());
    stepCamera(st, 100);
    const before = structuredClone(st);
    policy.sync('m-profile', 'menu');
    expect(st, 'a sibling keeps tween progress').toEqual(before);
    policy.sync('m-step1', 'menu');
    expect(st, 'Back keeps tween progress').toEqual(before);
    expect(policy.isHome(id, 'menu')).toBe(true);
    policy.sync(id, 'paused');
    expect(st.cur).toEqual(createCameraState().cur);
    expect(policy.isHome(id, 'paused')).toBe(false);
  }
});

it('Credits inherits the camera and backdrop of its opener', () => {
  const st = createCameraState(), policy = createScreenCamera(st);
  setCameraTarget(st, wardrobeTarget(false, 200), 0);
  policy.sync('m-step1', 'menu');
  const before = structuredClone(st);
  policy.sync('m-credits', 'menu');
  expect(st).toEqual(before);
  expect(policy.isHome('m-credits', 'menu')).toBe(true);
  policy.sync('m-online', 'menu');
  policy.sync('m-credits', 'menu');
  expect(st.cur).toEqual(createCameraState().cur);
  expect(policy.isHome('m-credits', 'menu')).toBe(false);
  policy.sync('m-settings', 'paused');
  policy.sync('m-credits', 'paused');
  expect(policy.isHome('m-credits', 'paused')).toBe(false);
});
