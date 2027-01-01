import type { TouchJump } from '../config/types';
import { mousePlayer, tiltTapSide, usesTouch, type DeviceEnv } from './devices';
import type { Side } from './types';
import { isMatchRunning } from '../sim/phase-class';

/** Fallback mouse tap: duration and movement limits remain strict. */
export const TAP_MS = 200, TAP_PX = 8;

export type PointerPress =
  | { kind: 'ignore' }
  | { kind: 'reaction' | 'mouse-jump' | 'mouse-drag' | 'tilt-jump' | 'stick' | 'touch-jump'; side: number };

/** The control under a press where only controls count (#3247): the stick or cross, the jump button, or free court. */
export type ControlHit = 'move' | 'jump' | null;

/** Gameplay routing only; overlays and browser effects stay in the adapter. */
export function pointerPress(
  env: DeviceEnv, sides: readonly Pick<Side, 'stickId'>[],
  event: { pointerType: string; button: number }, leftHalf: boolean, locked: boolean, touchJump: TouchJump,
  /** Set for one person with fixed controls and auto-hide off; undefined keeps the wide areas. */
  hit?: ControlHit,
): PointerPress {
  if (event.pointerType === 'mouse') {
    const side = mousePlayer(env);
    if (side < 0) return { kind: 'ignore' };
    return { kind: event.button === 2 ? 'reaction' : locked ? 'mouse-jump' : 'mouse-drag', side };
  }
  const tilt = tiltTapSide(env, leftHalf);
  if (tilt >= 0) return { kind: 'tilt-jump', side: tilt };
  const two = env.twoHumans(), side = two && !leftHalf ? 1 : 0;
  if (!usesTouch(env, side)) return { kind: 'ignore' };
  if (hit !== undefined && !two) {
    if (hit === 'jump') return { kind: 'touch-jump', side: 0 };
    return hit === 'move' && sides[0].stickId === null ? { kind: 'stick', side: 0 } : { kind: 'ignore' };
  }
  if (!two && touchJump === 'stick') return sides[0].stickId === null ? { kind: 'stick', side: 0 } : { kind: 'ignore' };
  if (!two && !leftHalf) return { kind: 'touch-jump', side: 0 };
  if (sides[side].stickId === null) return { kind: 'stick', side };
  return two ? { kind: 'touch-jump', side } : { kind: 'ignore' };
}

export function mouseDragMoved(side: Pick<Side, 'moved' | 'downX' | 'downY'>, x: number, y: number): boolean {
  return side.moved || Math.hypot(x - side.downX, y - side.downY) > TAP_PX;
}

/** A press that offers itself to the figure of the arena: never with a captured mouse, whose place on the screen nobody sees,
 * nor a press that makes the player jump, from the countdown to the end of the rally. With two players on touch a short stick tap jumps too. */
export function mayTapFigure(press: PointerPress, locked: boolean, phase: string, twoHumans: boolean): boolean {
  const jumps = press.kind === 'touch-jump' || press.kind === 'tilt-jump' || (press.kind === 'stick' && twoHumans);
  return !locked && !(jumps && (phase === 'countdown' || phase === 'serve' || phase === 'play'));
}

/** Co-op stick tap. A browser cancellation ends the contact without a jump: the player did not lift the finger (#2650). */
export function stickTapJump(side: Pick<Side, 'moved' | 'downT'>, event: { type: string }, twoHumans: boolean, now: number): boolean {
  return event.type === 'pointerup' && twoHumans && !side.moved && now - side.downT < 180;
}

export function mouseTapJump(
  side: Pick<Side, 'moved' | 'downT'>, event: { type: string; button: number }, now: number, rightOwner: number,
): boolean {
  return event.type === 'pointerup' && event.button === 0 && !side.moved && now - side.downT < TAP_MS && rightOwner < 0;
}

export function pointerReactionEnd(event: { pointerType: string; button: number; type: string }): 'release' | 'cancel' | null {
  if (event.pointerType !== 'mouse') return null;
  if (event.type === 'pointercancel') return 'cancel';
  return event.button === 2 ? 'release' : null;
}

/** Releasing an unowned finger must not change a held jump. */
export function jumpAfterPointerRelease(extra: ReadonlySet<number | string>, id: number, held: boolean): boolean | null {
  return extra.has(id) && extra.size === 1 ? held : null;
}

export function reactionAim(x: number, y: number): { x: number; y: number } {
  const len = Math.hypot(x, y);
  return { x: len > 1 ? x / len : x, y: len > 1 ? y / len : y };
}

export function pauseAfterPointerUnlock(menuOpen: boolean, phase: string): boolean {
  return !menuOpen && isMatchRunning(phase);
}
