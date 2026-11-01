import type { Device } from '../storage/types';

// Eingabegerät-Auflösung: rein, alle Laufzeitwerte kommen über DeviceEnv
export interface DeviceEnv { devs: readonly [Device, Device]; isBot(i: number): boolean; twoHumans(): boolean; /** Seite wird gerade von einem Gamepad gesteuert (überlagert das gespeicherte Gerät) */ pad?(i: number): boolean }
export type KeySet = 'wasd' | 'arrows';

export function devOf(env: DeviceEnv, i: number): Device { return !env.isBot(i) && env.pad?.(i) ? 'gamepad' : env.devs[i]; }
export function usesKeys(env: DeviceEnv, i: number, set: KeySet): boolean {
  const d = devOf(env, i);
  return !env.isBot(i) && (d === set || (d === 'auto' && (!env.twoHumans() || i === 0)));
}
export function usesTouch(env: DeviceEnv, i: number): boolean {
  const d = devOf(env, i);
  return !env.isBot(i) && (d === 'touch' || d === 'auto');
}
export function mousePlayer(env: DeviceEnv): number {
  for (let i = 0; i < 2; i++) {
    const d = devOf(env, i);
    if (!env.isBot(i) && (d === 'mouse' || (d === 'auto' && !env.twoHumans() && i === 0))) return i;
  }
  return -1;
}
/** Ein menschlicher Spieler steuert per Zeiger (Maus, Touch, Alle Geräte): der Klick ist Steuereingabe */
export function pointerControlled(env: DeviceEnv): boolean { return mousePlayer(env) >= 0 || usesTouch(env, 0) || usesTouch(env, 1); }
export function withPads(env: DeviceEnv, pad: (i: number) => boolean): DeviceEnv { return { ...env, pad }; }
