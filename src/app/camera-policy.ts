import { screensWhere, type ScreenId } from '../config/screens';
import { resetCamera, type CameraState } from '../game/camera';

/** Ansichten, die den Kamera-Zoom behalten: Hauptmenü samt Überlagerungen (Shop, Quests, Erfolge, Replays, News, Einstellungen) und Umkleide. */
const ZOOM_SCREENS: ReadonlySet<ScreenId> = new Set(screensWhere('zoom'));

/** Ansicht wird sichtbar: nur diese behalten den Zoom, alles andere (Spielen, Match) sieht sofort Zoom 1. */
export function cameraForScreen(st: CameraState, screenId: ScreenId): void {
  if (!ZOOM_SCREENS.has(screenId)) resetCamera(st);
}
