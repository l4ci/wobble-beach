import { H, W } from '../config/constants';

/**
 * Kamera als reine Daten: Weltpunkt (x, y) liegt bei Zoom `zoom` auf dem Bildschirm-Anker (ax, ay) (Anteil 0..1 von
 * Breite/Höhe). Browserfrei; `render/view.ts` leitet daraus die Transformation ab, `app/` kopiert pro Frame.
 */
export interface Camera { x: number; y: number; zoom: number; ax: number; ay: number }
export interface CameraState { cur: Camera; from: Camera; to: Camera; t: number; dur: number }

const IDENTITY: Camera = { x: W / 2, y: H / 2, zoom: 1, ax: 0.5, ay: 0.5 };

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

/** Umkleide-Kamera: Zoom, Dauer des Tweens, Abstand des Fokus (Kopf) über dem Boden und Bildschirm-Anker je Ausrichtung. */
export type WardrobeFocus = 'head' | 'body';
export const WARDROBE_ZOOM = 5.5;
const WARDROBE_BODY_ZOOM = 3.3;
const WARDROBE_BODY_BELOW_HEAD = 45;
export const WARDROBE_TWEEN_MS = 350;
export const WARDROBE_HEAD_ABOVE_GROUND = 93;
export const WARDROBE_ANCHOR = { landscape: { ax: 0.28, ay: 0.36 }, portrait: { ax: 0.5, ay: 0.25 } } as const;

/** Ziel der Umkleide-Kamera für die aktuelle Ausrichtung: Figur links vom Panel (Querformat) bzw. oben über dem Sheet (Hochformat). */
export function wardrobeTarget(portrait: boolean, x: number, y: number, focus: WardrobeFocus = 'head', compact = portrait): Camera {
  // Center the lower silhouette and fit the full body-item envelope above the portrait sheet.
  if (focus === 'body') return { x, y: y + WARDROBE_BODY_BELOW_HEAD, zoom: WARDROBE_BODY_ZOOM, ax: portrait ? 0.5 : 0.28, ay: portrait ? 0.29 : 0.52 };
  // Only compact landscape needs extra sky space for its headline; desktop keeps its head framing.
  const anchor = portrait ? WARDROBE_ANCHOR.portrait : { ...WARDROBE_ANCHOR.landscape, ay: compact ? 0.48 : WARDROBE_ANCHOR.landscape.ay };
  return { x, y, zoom: WARDROBE_ZOOM, ...anchor };
}

/** Ausrichtung hat sich geändert (Resize/Rotation) bei offener Umkleide: ohne Tween auf das Ziel der neuen Ausrichtung. */
export function retargetWardrobe(st: CameraState, portrait: boolean, x: number, y: number, focus: WardrobeFocus = 'head', compact = portrait): void {
  const to = wardrobeTarget(portrait, x, y, focus, compact);
  if (st.t < st.dur) st.to = to;   // laufender Tween (Öffnen/Zurück): nur das Ziel tauschen, Fortschritt bleibt
  else setCameraTarget(st, to, 0);
}

/** Harter Reset auf Zoom 1, ohne Tween: für jede Ansicht, die nicht Umkleide oder Hauptmenü ist, und für den Matchstart. */
export function resetCamera(st: CameraState): void {
  if (st.cur.zoom === 1 && st.to.zoom === 1) return;   // Normalfall im Match: nichts allozieren
  setCameraTarget(st, { ...IDENTITY }, 0);
}
