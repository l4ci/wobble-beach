import { unlockAudio } from './context';

/**
 * Gestures that may start audio. Browsers differ in which one counts (iOS: touchend and click; desktop: pointerdown,
 * keydown), so each one tries; one that comes too early costs only a `resume()` that waits.
 */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'mousedown', 'click', 'keydown'] as const;

/**
 * Unlocks audio on the first gesture anywhere in the page (#2304): a key, a press on a menu button, a tap outside the
 * canvas. Listens in the capture phase, so no handler that stops the event hides it. The listeners stay: a later
 * gesture resumes a context the browser suspended again (iOS interrupts audio for a call or Siri).
 */
export function installAudioUnlock(target: EventTarget): () => void {
  const onGesture = (): void => { unlockAudio(); };
  for (const type of GESTURES) target.addEventListener(type, onGesture, true);
  return () => { for (const type of GESTURES) target.removeEventListener(type, onGesture, true); };
}

let padPressed = false;
/**
 * A gamepad press has no DOM event, so the pad poll reports each frame's pads here. The first frame with a button down
 * tries the unlock once per press. Browsers that do not count a pad as a gesture keep the context suspended until a key
 * or a press does.
 */
export function unlockOnPadPress(pads: ArrayLike<Gamepad | null>): void {
  const down = Array.prototype.some.call(pads, (p: Gamepad | null) => !!p && Array.prototype.some.call(p.buttons, (b: GamepadButton | null) => !!b?.pressed));
  if (down && !padPressed) unlockAudio();
  padPressed = down;
}
