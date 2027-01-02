import { $ } from './dom';
import type { InputCapabilities } from '../profile/input-selection';
import { isHardwareKey, twoPlayerLock, type TwoPlayerEnv } from './device-lock';

/** DOM handles of the page shell: the elements exist in index.html for the whole session, so they are looked up once. */
export const menuEl = $('menu');
export const menuBtn = $('menubtn');

const queries = new Map<string, MediaQueryList>();
/** One query object per page: the input code asks on every tick, and a new query each time costs script time and garbage (#2896). */
function matches(query: string): boolean {
  let list = queries.get(query);
  if (!list) queries.set(query, list = matchMedia(query));
  return list.matches;
}

/** Pointer, tilt and Gamepad probes are live reads: hardware can change while the page is open. */
export const hasFine = (): boolean => matches('(any-pointer:fine)');
export const hasCoarse = (): boolean => matches('(any-pointer:coarse)');
/** Touch device with an orientation sensor API: "tilt" is selectable as a device (#132). */
export const hasTilt = (): boolean => hasCoarse() && typeof DeviceOrientationEvent !== 'undefined';
/** The browser exposes the Gamepad API; says nothing about connected pads. */
export const hasGamepadApi = (): boolean => typeof navigator.getGamepads === 'function';

/** Current input capabilities; local assignments must follow hardware changes without rewriting solo input preferences. */
export function localInputCapabilities(): InputCapabilities {
  return { hasFine: hasFine(), hasCoarse: hasCoarse(), hasTilt: hasTilt(), hasGamepadApi: hasGamepadApi() };
}

let keyboard = false;
/**
 * A browser cannot ask for a keyboard (#3329), so it shows itself by a key. A keyboard that leaves again is not noticed.
 * True once, and only if that key opens the two-player lock of a phone: elsewhere no panel has anything new to draw (#3349).
 */
export function noteKey(e: Pick<KeyboardEvent, 'code' | 'target'>): boolean {
  if (keyboard || !isHardwareKey(e)) return false;
  const { locked } = twoPlayerLock(deviceEnv());
  keyboard = true;
  return locked;
}

/** Collects the browser queries for `twoPlayerLock` (only here, never in the pure function). */
export function deviceEnv(): TwoPlayerEnv {
  const fine = hasFine() || matchMedia('(any-hover:hover)').matches;
  const pads = navigator.getGamepads?.() ?? [];
  return {
    coarseOnly: hasCoarse() && !fine,
    shortSide: Math.min(innerWidth, innerHeight),
    gamepads: pads.reduce((n, g) => n + (g?.connected ? 1 : 0), 0),
    keyboard,
  };
}
