import type { Device } from '../config/types';

// Eingabegerät-Auflösung: rein, alle Laufzeitwerte kommen über DeviceEnv
export interface DeviceEnv {
  devs: readonly [Device, Device];
  /** Solo preference, read live; two humans retain concrete assignments from devs. */
  selection?(i: number): readonly Exclude<Device, 'auto'>[];
  isBot(i: number): boolean;
  twoHumans(): boolean;
  /** Compatibility for legacy hosts without selections: shared sensor becomes touch. */
  localCoop?(): boolean;
  /** Assigned gamepad; only legacy hosts use it as an exclusive overlay. */
  pad?(i: number): boolean;
  tiltDenied?(): boolean;
}
export type KeySet = 'wasd' | 'arrows';

export function devOf(env: DeviceEnv, i: number): Device {
  if (!env.isBot(i) && env.pad?.(i)) return 'gamepad';
  const d = env.devs[i];
  if (d !== 'tilt') return d;
  // Touch statt Neigung: lokaler 2-Spieler-Modus (ein Sensor), verweigerte Berechtigung, oder Seite 2 neben einer Neigungs-Seite 1 (Turnier)
  if (env.tiltDenied?.()) return 'touch';
  if (env.selection) return d;
  return env.localCoop?.() || (i === 1 && env.devs[0] === 'tilt' && !env.isBot(0)) ? 'touch' : d;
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
/** Seite wird per Gerätekipp gesteuert; kein Stick (`usesTouch` bleibt falsch), Tippen aufs Feld springt. */
export function usesTilt(env: DeviceEnv, i: number): boolean { return usesSource(env, i, 'tilt'); }
export function mousePlayer(env: DeviceEnv): number {
  for (let i = 0; i < 2; i++) {
    if (usesSource(env, i, 'mouse')) return i;
  }
  return -1;
}
/** Ein menschlicher Spieler steuert per Zeiger (Maus, Touch, Alle Geräte): der Klick ist Steuereingabe */
export function pointerControlled(env: DeviceEnv): boolean { return mousePlayer(env) >= 0 || usesTouch(env, 0) || usesTouch(env, 1) || usesTilt(env, 0) || usesTilt(env, 1); }
export function withPads(env: DeviceEnv, pad: (i: number) => boolean): DeviceEnv { return { ...env, pad }; }
/** Seite, deren Tilt-Steuerung ein Tipp auf die Feldhälfte auslöst, sonst -1 (Einzelspieler: ganze Fläche = Seite 0). */
export function tiltTapSide(env: DeviceEnv, leftHalf: boolean): number {
  const side = env.twoHumans() ? (leftHalf ? 0 : 1) : 0;
  return usesTilt(env, side) ? side : -1;
}
