import { H, W } from '../config/constants';

/**
 * Kamera als reine Daten: Weltpunkt (x, y) liegt bei Zoom `zoom` auf dem Bildschirm-Anker (ax, ay) (Anteil 0..1 von
 * Breite/Höhe). Browserfrei; `render/view.ts` leitet daraus die Transformation ab, `app/` kopiert pro Frame.
 */
export interface Camera { x: number; y: number; zoom: number; ax: number; ay: number }
export interface CameraState { cur: Camera; from: Camera; to: Camera; t: number; dur: number }

export const IDENTITY_ZOOM = 1;
const IDENTITY: Camera = { x: W / 2, y: H / 2, zoom: IDENTITY_ZOOM, ax: 0.5, ay: 0.5 };

export function createCameraState(): CameraState {
  return { cur: { ...IDENTITY }, from: { ...IDENTITY }, to: { ...IDENTITY }, t: 0, dur: 0 };
}

/** Neues Ziel. Start ist `from` oder der aktuelle Ist-Wert; `durMs <= 0` springt sofort. */
export function setCameraTarget(st: CameraState, to: Camera, durMs: number, from: Camera = st.cur): void {
  st.from = { ...from }; st.to = { ...to }; st.t = 0; st.dur = durMs;
  st.cur = durMs > 0 ? { ...from } : { ...to };
}

const easeOut = (t: number): number => 1 - (1 - t) ** 3;
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Schreibt den Tween um `dtMs` fort (ease-out cubic); am Ende ist `cur` feldgenau `to`. */
export function stepCamera(st: CameraState, dtMs: number): void {
  if (st.t >= st.dur) return;
  st.t = Math.min(st.dur, st.t + dtMs);
  if (st.t >= st.dur) { st.cur = { ...st.to }; return; }
  const k = easeOut(st.t / st.dur), a = st.from, b = st.to;
  st.cur = { x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), zoom: mix(a.zoom, b.zoom, k), ax: mix(a.ax, b.ax, k), ay: mix(a.ay, b.ay, k) };
}
