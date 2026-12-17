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

/** #2573: what became of the pad a side lost in a local match: no pad of its model is back, one took the side again, or pads of its model are connected but none can be told apart. */
export type PadLossState = 'missing' | 'back' | 'unsure';
/**
 * Saved side claim (#2572) against the pads connected now: `absent[side]` means the pad stored for that side is not
 * connected; `free` names the connected pads no present side owns, oldest connection first.
 */
export interface PadFallbackFacts { absent: readonly [boolean, boolean]; free: readonly string[] }
/** What a side uses instead of its absent pad: `pad` names the free pad it takes, null for another device. */
export interface PadFallbackNotice { side: 0 | 1; device: Device; pad: string | null }
/**
 * Match start (#2572): with both players on pads, a side whose saved pad is absent takes a free pad, else its default
 * keyboard (WASD left, arrows right) or touch. Only the devices of this start change; the saved claim stays.
 */
export function padFallback(devices: readonly [Device, Device], facts: PadFallbackFacts | null, env: InputEnvironment): { devices: [Device, Device]; notices: PadFallbackNotice[] } {
  const out: [Device, Device] = [devices[0], devices[1]], notices: PadFallbackNotice[] = [];
  if (!facts || devices[0] !== 'gamepad' || devices[1] !== 'gamepad') return { devices: out, notices };
  const free = [...facts.free], localEnv = { ...env, localCoop: true };
  const pool = availableInputs(env).filter(d => d !== 'gamepad' && d !== 'tilt');
  for (const side of [0, 1] as const) {
    if (!facts.absent[side]) continue;
    const pad = free.shift();
    if (pad !== undefined) { notices.push({ side, device: 'gamepad', pad }); continue; }
    // Side 0 reaches the keyboard only when no pad is free, so an absent side 1 follows it there.
    const rest: Device = side === 0 && facts.absent[1] ? 'arrows' : out[1 - side];
    const pair = (d: Device): [Device, Device] => side === 0 ? [d, rest] : [rest, d];
    const own: Device = side === 0 ? 'wasd' : 'arrows';
    const pick = [own, ...pool].find(d => pool.includes(d as typeof pool[number]) && !inputConflict(pair(d), localEnv));
    if (pick === undefined) continue;   // nothing usable: the conflict check reports it
    out[side] = pick;
    notices.push({ side, device: pick, pad: null });
  }
  return { devices: out, notices };
}
