import type { Device, ProfileRef } from '../storage/types';

/**
 * Player-slot rules shared by match setup, tournament setup, wiring, profile service and bootstrap.
 * Pure and browserfree; callers pass `hasFine` (keyboard/mouse present) in.
 */

/** Profile ref meaning "whoever is the active profile at boot". */
export const ACTIVE_PROFILE = '__active' as const;

/** Rule 3: resolve the `__active` sentinel to the active profile id; other refs pass through. */
export function resolveActiveRef(ref: ProfileRef | undefined, activeId: string | null): string | null {
  return ref === ACTIVE_PROFILE ? activeId : (ref ?? null);
}

/**
 * Rule 2: a profile device `auto` ("all devices") is only valid for a single human.
 * With two humans it becomes a keyboard half per side (wasd left, arrows right), or touch without a keyboard.
 */
export function resolveAutoDevice(device: Device, side: 0 | 1, hasFine: boolean): Device {
  return device !== 'auto' ? device : hasFine ? (side === 0 ? 'wasd' : 'arrows') : 'touch';
}

/** Rule 1: two humans never share a keyboard. `devs[changed]` wins; the other side swaps wasd/arrows. Touch may be shared. */
export function separateDevices(devs: Device[], changed: 0 | 1): void {
  const other = 1 - changed;
  if (devs[other] === devs[changed] && devs[changed] !== 'touch') devs[other] = devs[changed] === 'tilt' ? 'touch' : devs[changed] === 'arrows' ? 'wasd' : 'arrows';   // ein Sensor: Neigung nur für eine Seite
}

/** A profile device is adopted unless it needs a keyboard/mouse the hardware lacks. */
export function canAdoptDevice(device: Device, hasFine: boolean): boolean {
  return hasFine || device === 'touch' || device === 'tilt' || device === 'auto';
}

/** Attaching a profile to a side in a two-human game: adopt its device (auto concretized per side), then separate. */
export function attachProfileDevice(devs: Device[], side: 0 | 1, device: Device, hasFine: boolean, tiltDenied = false): void {
  if (canAdoptDevice(device, hasFine)) devs[side] = resolveAutoDevice(effectiveDevice(device, tiltDenied), side, hasFine);
  separateDevices(devs, side);
}

/** Das Gerät, das tatsächlich gilt: verweigerte Neigungs-Berechtigung (iOS) macht aus 'tilt' ein 'touch'. */
export function effectiveDevice(device: Device, denied: boolean): Device { return denied && device === 'tilt' ? 'touch' : device; }

/** Effektive Geräte einer Turnier-Paarung (Anzeige und Spiel gleich): verweigert → Touch; ein Sensor → Seite 2 neben Neigung auf Seite 1 wird Touch. */
export function effectivePairing(a: Device, b: Device, denied: boolean): [Device, Device] {
  const l = effectiveDevice(a, denied), r = effectiveDevice(b, denied);
  return [l, l === 'tilt' && r === 'tilt' ? 'touch' : r];
}
