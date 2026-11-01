import { describe, expect, it } from 'vitest';
import { ScreenRouter } from '../../../src/ui/router';
import { cameraForScreen, createCameraState, resetCamera, retargetWardrobe, setCameraTarget, stepCamera, wardrobeTarget, WARDROBE_ANCHOR, type Camera } from '../../../src/game/camera';

const A: Camera = { x: 200, y: 407, zoom: 1, ax: 0.3, ay: 0.7 };
const B: Camera = { x: 200, y: 407, zoom: 3, ax: 0.27, ay: 0.4 };

describe('camera tween', () => {
  it('startet in der Identität (Zoom 1)', () => {
    expect(createCameraState().cur.zoom).toBe(1);
  });
  it('läuft nach der vollen Dauer feldgenau auf das Ziel (kein 0.999…)', () => {
    const st = createCameraState();
    setCameraTarget(st, B, 350, A);
    for (let i = 0; i < 40; i++) stepCamera(st, 1000 / 60);
    expect(st.cur).toStrictEqual(B);
  });
  it('ease-out: schon bei halber Zeit mehr als die Hälfte des Wegs', () => {
    const st = createCameraState();
    setCameraTarget(st, B, 400, A);
    stepCamera(st, 200);
    expect(st.cur.zoom).toBeGreaterThan(2);
    expect(st.cur.zoom).toBeLessThan(3);
  });
  it('dur = 0 springt in einem Schritt, auch ohne Zeitverlauf', () => {
    const st = createCameraState();
    setCameraTarget(st, B, 0, A);
    expect(st.cur).toStrictEqual(B);
    stepCamera(st, 16);
    expect(st.cur).toStrictEqual(B);
  });
  it('ohne from startet der Tween beim aktuellen Ist-Wert', () => {
    const st = createCameraState();
    setCameraTarget(st, B, 350, A);
    stepCamera(st, 100);
    const mid = { ...st.cur };
    setCameraTarget(st, A, 350);
    expect(st.cur).toStrictEqual(mid);
    for (let i = 0; i < 40; i++) stepCamera(st, 1000 / 60);
    expect(st.cur).toStrictEqual(A);
  });
});

describe('wardrobe camera', () => {
  it('Ziel hängt an der Ausrichtung: Querformat links, Hochformat oben', () => {
    expect(wardrobeTarget(false, 200, 407)).toMatchObject(WARDROBE_ANCHOR.landscape);
    expect(wardrobeTarget(true, 200, 407)).toMatchObject({ ax: 0.5, ay: 0.25 });
  });
  it('Rotation Quer → Hoch: Retarget springt auf die Hochformat-Anker', () => {
    const st = createCameraState();
    setCameraTarget(st, wardrobeTarget(false, 200, 407), 0);
    retargetWardrobe(st, true, 200, 407);
    expect(st.cur).toStrictEqual(wardrobeTarget(true, 200, 407));
  });
  it('Rotation Hoch → Quer: Retarget springt auf die Querformat-Anker', () => {
    const st = createCameraState();
    setCameraTarget(st, wardrobeTarget(true, 200, 407), 0);
    retargetWardrobe(st, false, 200, 407);
    expect(st.cur).toStrictEqual(wardrobeTarget(false, 200, 407));
  });
  it('resetCamera setzt mitten im Tween hart auf Zoom 1, ohne Resttween', () => {
    const st = createCameraState();
    setCameraTarget(st, wardrobeTarget(false, 200, 407), 350, A);
    stepCamera(st, 100);
    resetCamera(st);
    expect(st.cur.zoom).toBe(1);
    stepCamera(st, 16);
    expect(st.cur.zoom).toBe(1);
  });
  it('Resize mitten im Öffnen-Tween: Tween läuft weiter, nur das Ziel wechselt', () => {
    const st = createCameraState();
    setCameraTarget(st, wardrobeTarget(false, 200, 407), 350, A);
    stepCamera(st, 100);
    const t = st.t;
    retargetWardrobe(st, true, 200, 407);
    expect(st.t).toBe(t);
    expect(st.dur).toBe(350);
    for (let i = 0; i < 40; i++) stepCamera(st, 1000 / 60);
    expect(st.cur).toStrictEqual(wardrobeTarget(true, 200, 407));
  });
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
});
