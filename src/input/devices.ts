import type { Device } from '../storage/types';

// Eingabegerät-Auflösung: rein, alle Laufzeitwerte kommen über DeviceEnv
export interface DeviceEnv { devs: readonly [Device, Device]; isBot(i: number): boolean; twoHumans(): boolean; /** Lokaler 2-Spieler-Modus auf einem Gerät: beide teilen sich den Sensor, 'tilt' gilt als Touch (Turnier zählt nicht) */ localCoop?(): boolean; /** Seite wird gerade von einem Gamepad gesteuert (überlagert das gespeicherte Gerät) */ pad?(i: number): boolean; /** Neigung wurde verweigert (iOS): 'tilt'-Seiten fallen auf Touch zurück */ tiltDenied?(): boolean }
export type KeySet = 'wasd' | 'arrows';

export function devOf(env: DeviceEnv, i: number): Device {
  if (!env.isBot(i) && env.pad?.(i)) return 'gamepad';
  const d = env.devs[i];
  if (d !== 'tilt') return d;
  // Touch statt Neigung: lokaler 2-Spieler-Modus (ein Sensor), verweigerte Berechtigung, oder Seite 2 neben einer Neigungs-Seite 1 (Turnier)
  return env.localCoop?.() || env.tiltDenied?.() || (i === 1 && env.devs[0] === 'tilt' && !env.isBot(0)) ? 'touch' : d;
}
export function usesKeys(env: DeviceEnv, i: number, set: KeySet): boolean {
  const d = devOf(env, i);
  return !env.isBot(i) && (d === set || (d === 'auto' && (!env.twoHumans() || i === 0)));
}
export function usesTouch(env: DeviceEnv, i: number): boolean {
  const d = devOf(env, i);
  return !env.isBot(i) && (d === 'touch' || d === 'auto');
}
/** Seite wird per Gerätekipp gesteuert; kein Stick (`usesTouch` bleibt falsch), Tippen aufs Feld springt. */
export function usesTilt(env: DeviceEnv, i: number): boolean { return !env.isBot(i) && devOf(env, i) === 'tilt'; }
export function mousePlayer(env: DeviceEnv): number {
  for (let i = 0; i < 2; i++) {
    const d = devOf(env, i);
    if (!env.isBot(i) && (d === 'mouse' || (d === 'auto' && !env.twoHumans() && i === 0))) return i;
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
