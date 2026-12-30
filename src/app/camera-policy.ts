import { screenMeta, type ScreenId } from '../config/screens';
import { resetCamera, type CameraState } from '../game/camera';
import type { HomeCamera } from './scene-interaction';

export type CameraDecision = 'home' | 'court' | 'keep' | 'inherit';
type CameraMode = Exclude<CameraDecision, 'inherit'>;

/** The wardrobe retains its existing camera; Credits and Feedback inherit their opener. Home cards select the home scene explicitly. */
export function cameraDecision(id: ScreenId): CameraDecision {
  if (id === 'm-credits' || id === 'm-feedback') return 'inherit';
  if (id === 'm-inventory') return 'keep';
  return screenMeta(id).zoom ? 'home' : 'court';
}
function modeFor(id: ScreenId | null, phase: string, inherited: CameraMode): CameraMode {
  const decision = id ? cameraDecision(id) : 'court';
  const mode = decision === 'inherit' ? inherited : decision;
  // Settings, profile and stats can also sit over a paused match. Its camera and scene stay on the court.
  return mode === 'home' && phase !== 'menu' ? 'court' : mode;
}

/** Apply before the next draw, including when a card is entered directly with no existing home zoom. */
export function cameraForScreen(st: CameraState, id: ScreenId | null, home?: Pick<HomeCamera, 'focus'>, phase = 'menu', inherited: CameraMode = 'home'): CameraMode {
  const mode = modeFor(id, phase, inherited);
  if (mode === 'court') resetCamera(st);
  else if (mode === 'home') home?.focus();
  return mode;
}

/** Shared by router and frame: the camera target, centred figure and net visibility follow the same decision. */
export function createScreenCamera(st: CameraState, home?: Pick<HomeCamera, 'focus'>) {
  let inherited: CameraMode = 'home';
  return {
    sync(id: ScreenId | null, phase: string): void { inherited = cameraForScreen(st, id, home, phase, inherited); },
    isHome(id: ScreenId | null, phase: string): boolean { return modeFor(id, phase, inherited) === 'home'; },
  };
}
