import { screensWhere, type ScreenId } from '../config/screens';
import { resetCamera, type CameraState } from '../game/camera';

/** Views that keep the camera zoom: the main menu with its overlays (shop, quests, achievements, replays, news, settings) and the wardrobe. */
const ZOOM_SCREENS: ReadonlySet<ScreenId> = new Set(screensWhere('zoom'));

/** A view becomes visible: only these keep the zoom; everything else (play, match) sees zoom 1 at once. */
export function cameraForScreen(st: CameraState, screenId: ScreenId): void {
  if (!ZOOM_SCREENS.has(screenId)) resetCamera(st);
}
