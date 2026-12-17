import type { Device, ProfileRef } from '../config/types';
import { availableInputs, type InputCapabilities } from './input-selection';

export const ACTIVE_PROFILE = '__active' as const;
export function resolveActiveRef(ref: ProfileRef | undefined, activeId: string | null): string | null {
  return ref === ACTIVE_PROFILE ? activeId : (ref ?? null);
}
export interface InputEnvironment extends InputCapabilities { gamepads: number; localCoop?: boolean }
/** `pad-claim` (#2571) comes only from the match setup: two humans on pads have not claimed their sides. */
export type InputConflict = 'shared' | 'unavailable' | 'gamepads' | 'tilt-local' | 'pad-claim';

/** Reports a conflict without changing either player's chosen assignment. Touch has two independent field halves. */
export function inputConflict(devices: readonly Device[], env: InputEnvironment): InputConflict | null {
  if (env.localCoop && devices.includes('tilt')) return 'tilt-local';
  const available = availableInputs(env);
  if (devices.some(d => d === 'auto' || !available.includes(d))) return 'unavailable';
  if (devices.filter(d => d === 'gamepad').length > env.gamepads) return 'gamepads';
  if (devices[0] === devices[1] && devices[0] !== 'touch' && devices[0] !== 'gamepad') return 'shared';
  return null;
}

/** A broken assignment on the other side must not prevent this side from repairing its own. */
export function canAssignInput(device: Device, other: Device, env: InputEnvironment): boolean {
  if (inputConflict([device], env)) return false;
  if (device === other && device !== 'touch' && device !== 'gamepad') return false;
  return device !== 'gamepad' || env.gamepads >= (other === 'gamepad' ? 2 : 1);
}

/** Permission fallback is independent of optional setup allocation. */
export function effectiveDevice(device: Device, denied: boolean): Device { return denied && device === 'tilt' ? 'touch' : device; }
/** With an environment, keep as many assignments as possible; ties favor P1, then INPUT_ORDER. */
export function effectivePairing(a: Device, b: Device, denied: boolean, env?: InputEnvironment): [Device, Device] {
  const preferred: [Device, Device] = [effectiveDevice(a, denied), effectiveDevice(b, denied)];
  if (!env || !inputConflict(preferred, env)) return preferred;
  const available = availableInputs(env).filter(d => d !== 'tilt'); // Never acquire sensor permission implicitly.
  let best = preferred, changes = 3;
  for (const left of [preferred[0], ...available]) for (const right of [preferred[1], ...available]) {
    const pair: [Device, Device] = [left, right];
    const changed = Number(left !== preferred[0]) + Number(right !== preferred[1]);
    if (changed < changes && !inputConflict(pair, env)) { best = pair; changes = changed; }
  }
  return best; // No valid allocation: retain the choices so the validator can explain why.
}
