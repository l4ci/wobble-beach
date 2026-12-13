import type { Device } from '../config/types';

// Input device resolution: pure, all runtime values come through DeviceEnv
export interface DeviceEnv {
  devs: readonly [Device, Device];
  /** Solo preference, read live; two humans retain concrete assignments from devs. */
  selection?(i: number): readonly Exclude<Device, 'auto'>[];
  isBot(i: number): boolean;
  twoHumans(): boolean;
  /** Assigned gamepad; an exclusive overlay for two humans, solo selections keep their independent sources. */
  pad?(i: number): boolean;
  tiltDenied?(): boolean;
}
export type KeySet = 'wasd' | 'arrows';

export function devOf(env: DeviceEnv, i: number): Device {
  if (!env.isBot(i) && env.pad?.(i)) return 'gamepad';
  const d = env.devs[i];
  // Touch instead of tilt only on denied permission. Two people at one device (2p, tournament) never start on tilt:
  // match setup, the tournament overlay and newGame refuse it as `tilt-local` (#2439), so no fallback is needed here.
  return d === 'tilt' && env.tiltDenied?.() ? 'touch' : d;
}
/** Live source eligibility; explicit two-player assignments retain their own devices. */
export function usesSource(env: DeviceEnv, i: number, source: Exclude<Device, 'auto'>): boolean {
  if (env.isBot(i)) return false;
  if (env.selection && !env.twoHumans()) {
    const selected = env.selection(i);
    if (source === 'touch' && env.tiltDenied?.() && selected.includes('tilt')) return true;
    if (source === 'tilt' && env.tiltDenied?.()) return false;
    return selected.includes(source);
  }
  const d = devOf(env, i);
  if (source === 'gamepad') return d === 'gamepad' || d === 'auto';
  if (d === source) return true;
  return d === 'auto' && (source === 'touch' || ((source === 'wasd' || source === 'arrows') && (!env.twoHumans() || i === 0)) || (source === 'mouse' && !env.twoHumans() && i === 0));
}
export function usesKeys(env: DeviceEnv, i: number, set: KeySet): boolean {
  return usesSource(env, i, set);
}
export function usesTouch(env: DeviceEnv, i: number): boolean { return usesSource(env, i, 'touch'); }
/** The side is steered by tilting the device; no stick (`usesTouch` stays false), a tap on the court jumps. */
export function usesTilt(env: DeviceEnv, i: number): boolean { return usesSource(env, i, 'tilt'); }
export function mousePlayer(env: DeviceEnv): number {
  for (let i = 0; i < 2; i++) {
    if (usesSource(env, i, 'mouse')) return i;
  }
  return -1;
}
/** A human player steers by pointer (mouse, touch, all devices): the click is control input */
export function pointerControlled(env: DeviceEnv): boolean { return mousePlayer(env) >= 0 || usesTouch(env, 0) || usesTouch(env, 1) || usesTilt(env, 0) || usesTilt(env, 1); }
export function withPads(env: DeviceEnv, pad: (i: number) => boolean): DeviceEnv { return { ...env, pad }; }
/** The side whose tilt control a tap on its court half triggers, else -1 (single player: whole area = side 0). */
export function tiltTapSide(env: DeviceEnv, leftHalf: boolean): number {
  const side = env.twoHumans() ? (leftHalf ? 0 : 1) : 0;
  return usesTilt(env, side) ? side : -1;
}
