import { describe, expect, it } from 'vitest';
import { createCameraState, setCameraTarget, stepCamera, type Camera } from '../../../src/game/camera';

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
