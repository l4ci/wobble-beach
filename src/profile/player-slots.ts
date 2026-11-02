import type { Device, ProfileRef } from '../config/types';
import { availableInputs, type InputCapabilities } from './input-selection';

export const ACTIVE_PROFILE = '__active' as const;
export function resolveActiveRef(ref: ProfileRef | undefined, activeId: string | null): string | null {
  return ref === ACTIVE_PROFILE ? activeId : (ref ?? null);
}
export interface InputEnvironment extends InputCapabilities { gamepads: number; localCoop?: boolean }
export type InputConflict = 'shared' | 'unavailable' | 'gamepads' | 'tilt-local';

/** Reports a conflict without changing either player's chosen assignment. Touch has two independent field halves. */
export function inputConflict(devices: readonly Device[], env: InputEnvironment): InputConflict | null {
  if (env.localCoop && devices.includes('tilt')) return 'tilt-local';
  const available = availableInputs(env);
  if (devices.some(d => d === 'auto' || !available.includes(d))) return 'unavailable';
  if (devices.filter(d => d === 'gamepad').length > env.gamepads) return 'gamepads';
  if (devices[0] === devices[1] && devices[0] !== 'touch' && devices[0] !== 'gamepad') return 'shared';
  return null;
}

/** Permission denial is the only automatic fallback; a conflict never reallocates the other player. */
export function effectiveDevice(device: Device, denied: boolean): Device { return denied && device === 'tilt' ? 'touch' : device; }
export function effectivePairing(a: Device, b: Device, denied: boolean): [Device, Device] {
  return [effectiveDevice(a, denied), effectiveDevice(b, denied)];
}
