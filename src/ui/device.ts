import { $ } from './dom';
import type { InputCapabilities } from '../profile/input-selection';
import type { TwoPlayerEnv } from './device-lock';

/** DOM handles of the page shell: the elements exist in index.html for the whole session, so they are looked up once. */
export const menuEl = $('menu');
export const menuBtn = $('menubtn');

/** Pointer, tilt and Gamepad probes are live reads: hardware can change while the page is open. */
export const hasFine = (): boolean => matchMedia('(any-pointer:fine)').matches;
export const hasCoarse = (): boolean => matchMedia('(any-pointer:coarse)').matches;
/** Touch device with an orientation sensor API: "tilt" is selectable as a device (#132). */
export const hasTilt = (): boolean => hasCoarse() && typeof DeviceOrientationEvent !== 'undefined';
/** The browser exposes the Gamepad API; says nothing about connected pads. */
export const hasGamepadApi = (): boolean => typeof navigator.getGamepads === 'function';

/** Current input capabilities; local assignments must follow hardware changes without rewriting solo input preferences. */
export function localInputCapabilities(): InputCapabilities {
  return { hasFine: hasFine(), hasCoarse: hasCoarse(), hasTilt: hasTilt(), hasGamepadApi: hasGamepadApi() };
}

/** Collects the browser queries for `twoPlayerLock` (only here, never in the pure function). */
export function deviceEnv(): TwoPlayerEnv {
  const fine = hasFine() || matchMedia('(any-hover:hover)').matches;
  const pads = navigator.getGamepads?.() ?? [];
  return {
    coarseOnly: hasCoarse() && !fine,
    shortSide: Math.min(innerWidth, innerHeight),
    gamepads: pads.reduce((n, g) => n + (g?.connected ? 1 : 0), 0),
  };
}
