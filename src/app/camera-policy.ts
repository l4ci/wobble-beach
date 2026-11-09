import { screensWhere, type ScreenId } from '../config/screens';
import { resetCamera, type CameraState } from '../game/camera';

/** Ansichten, die den Kamera-Zoom behalten: Umkleide und Hauptmenü (Rück-Tween). */
const ZOOM_SCREENS: ReadonlySet<ScreenId> = new Set(screensWhere('zoom'));

/** Ansicht wird sichtbar: nur Umkleide und Hauptmenü behalten den Zoom, alles andere sieht sofort Zoom 1. */
export function cameraForScreen(st: CameraState, screenId: ScreenId): void {
  if (!ZOOM_SCREENS.has(screenId)) resetCamera(st);
}
