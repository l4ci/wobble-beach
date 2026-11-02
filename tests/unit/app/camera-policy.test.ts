import { describe, expect, it } from 'vitest';
import { ScreenRouter } from '../../../src/ui/router';
import { cameraForScreen } from '../../../src/app/camera-policy';
import { createCameraState, setCameraTarget, stepCamera, wardrobeTarget } from '../../../src/game/camera';

describe('Bildschirm → Kamera (Naht: Router.onShow)', () => {
  it('Profil mitten im Rück-Tween sichtbar: Zoom 1 schon ohne Tick (vor dem nächsten Draw)', () => {
    const st = createCameraState();
    const router = new ScreenRouter();
    router.onShow = id => cameraForScreen(st, id);
    const hosts = { 'm-step1': { hidden: false }, 'm-inventory': { hidden: true }, 'm-profile': { hidden: true } };
    for (const [id, h] of Object.entries(hosts)) router.register({ id, group: 'menu' }, h);
    setCameraTarget(st, wardrobeTarget(false, 200, 407), 0);
    setCameraTarget(st, { x: 200, y: 407, zoom: 1, ax: 0.5, ay: 0.5 }, 350);   // Back: Rück-Tween
    stepCamera(st, 100);
    expect(st.cur.zoom).toBeGreaterThan(1);
    router.show('m-profile');
    expect(st.cur.zoom).toBe(1);
    router.show('m-step1');
    setCameraTarget(st, wardrobeTarget(false, 200, 407), 0);
    router.show('m-inventory');
    expect(st.cur.zoom).toBeGreaterThan(1);   // Umkleide behält den Zoom
  });

  it.each(['m-inventory', 'm-step1'])('%s behält den Zoom', id => {
    const st = createCameraState();
    setCameraTarget(st, wardrobeTarget(false, 200, 407), 0);
    cameraForScreen(st, id);
    expect(st.cur.zoom).toBeGreaterThan(1);
  });

  it.each(['m-profile', 'm-settings', 'm-shop'])('%s setzt den Zoom hart auf 1', id => {
    const st = createCameraState();
    setCameraTarget(st, wardrobeTarget(false, 200, 407), 0);
    cameraForScreen(st, id);
    expect(st.cur.zoom).toBe(1);
  });
});
