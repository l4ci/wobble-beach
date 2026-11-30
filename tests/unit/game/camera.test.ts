import { describe, expect, it } from 'vitest';
import { cameraTransform, createCameraState, homeTarget, resetCamera, retargetWardrobe, setCameraTarget, stepCamera, wardrobeTarget, type Camera } from '../../../src/game/camera';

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
    expect(wardrobeTarget(false, 200, 407).ax).toBeLessThan(0.3);
    expect(wardrobeTarget(true, 200, 407)).toMatchObject({ ax: 0.5 });
    expect(wardrobeTarget(true, 200, 407).ay).toBeLessThan(0.48);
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
  it('resetCamera (#1687): a home view at exactly zoom 1 with its own anchor still returns to the identity', () => {
    const st = createCameraState();
    setCameraTarget(st, { x: 400, y: 512, zoom: 1, ax: 0.5, ay: 0.72 }, 0);
    resetCamera(st);
    expect(st.cur).toStrictEqual({ x: 400, y: 300, zoom: 1, ax: 0.5, ay: 0.5 });
    expect(st.to).toStrictEqual(st.cur);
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
});

it.each([false, true])('451 every category shares the full figure and ball target (portrait %s)', portrait => {
  const head = wardrobeTarget(portrait, 200, 407, 'head');
  const body = wardrobeTarget(portrait, 200, 407, 'body');
  expect(head).toEqual(body);
  expect(head.zoom).toBeLessThanOrEqual(3.3);
});

it.each([[1280, 800], [844, 390], [393, 851], [320, 568]])('451 fits the cosmetic envelope with 8px clearance at %sx%s', (width, height) => {
  const portrait = height > width;
  const scene = { left: 8, top: 124, right: portrait ? width - 8 : width * 0.57 - 8, bottom: portrait ? height * 0.48 - 8 : height - 8 };
  const cam = wardrobeTarget(portrait, 200, 407, 'head', width < 1000, { width, height, scene });
  const s = Math.min(width / 800, height / 600) * cam.zoom;
  const left = cam.ax * width + (74 - cam.x) * s, right = cam.ax * width + (256 - cam.x) * s;
  const top = cam.ay * height + (342 - cam.y) * s, bottom = cam.ay * height + (512 - cam.y) * s;
  expect(left).toBeGreaterThanOrEqual(scene.left + 8 - 1e-8);
  expect(right).toBeLessThanOrEqual(scene.right - 8 + 1e-8);
  expect(top).toBeGreaterThanOrEqual(scene.top + 8 - 1e-8);
  expect(bottom).toBeLessThanOrEqual(scene.bottom - 8 + 1e-8);
});

describe('homeTarget (#1126): the large wobble of the Lobby home', () => {
  /** Stage values of the mockup docs/design/2026-11-15-overlay-home.html, section H, concept V1. */
  const sizes = [
    { name: 'portrait 390x844', width: 390, height: 844, stage: { left: 0, top: 230, right: 390, bottom: 640 }, tall: [200, 293] },
    { name: 'landscape 844x390', width: 844, height: 390, stage: { left: 0, top: 80, right: 844, bottom: 270 }, tall: [110, 196] },
    { name: 'desktop 1280x800', width: 1280, height: 800, stage: { left: 0, top: 200, right: 1280, bottom: 600 }, tall: [150, 401] },
    { name: 'narrow 320x568', width: 320, height: 568, stage: { left: 0, top: 170, right: 320, bottom: 400 }, tall: [80, 160] },
    /** #1687: iPhone Duo inner display in landscape, browser chrome shown (871x553 CSS px, stage measured on the build). */
    { name: 'wide low 871x553', width: 871, height: 553, stage: { left: 0, top: 230, right: 871, bottom: 397 }, tall: [90, 160] },
  ];
  for (const { name, width, height, stage, tall } of sizes) {
    it(`${name}: the figure is large, stays inside the stage and stands on its bottom line`, () => {
      const cam = homeTarget(200, { width, height, stage });
      const { s, ox, oy } = cameraTransform(width, height, cam);
      const top = oy + (500 - 158) * s, bottom = oy + (500 + 12) * s, left = ox + (200 - 54) * s, right = ox + (200 + 54) * s;
      expect(top).toBeGreaterThanOrEqual(stage.top); expect(bottom).toBeCloseTo(stage.bottom, 6);
      expect(left).toBeGreaterThanOrEqual(0); expect(right).toBeLessThanOrEqual(width);
      expect(110 * s).toBeGreaterThanOrEqual(tall[0]); expect(110 * s).toBeLessThanOrEqual(tall[1]);   // the visible body of the wobble
    });
  }
  it('#1687: a stage too low for the natural size shrinks the wobble instead of letting it cover the controls', () => {
    const stage = { left: 0, top: 200, right: 844, bottom: 300 };
    const cam = homeTarget(400, { width: 844, height: 390, stage });
    const { s, oy } = cameraTransform(844, 390, cam);
    expect(cam.zoom).toBeLessThan(1);
    expect(oy + (500 - 158) * s).toBeGreaterThanOrEqual(stage.top);
    expect(oy + (500 + 12) * s).toBeCloseTo(stage.bottom, 6);
  });
  it('anchors the ground line horizontally centred on the stage bottom', () => {
    const cam = homeTarget(260, { width: 400, height: 800, stage: { left: 0, top: 200, right: 400, bottom: 600 } });
    expect(cam.ax).toBe(0.5); expect(cam.ay).toBe(0.75); expect(cam.x).toBe(260); expect(cam.y).toBe(512);
  });
});
