import type { ColorName } from '../data/colors';
import type { ProfileStats } from '../data/achievements';
import type { CustomRules, GameMode } from '../config/rules';

export type Device = 'auto' | 'mouse' | 'wasd' | 'arrows' | 'touch';
/** Profile id, '__active' (= whoever is active at boot) or no profile. */
export type ProfileRef = string | '__active' | null;

/** Gespeicherte Skin-Auswahl: Kopfform-ID plus Teil-IDs; Auflösung in render/skins/registry. */
export interface SkinRef { id: string; parts: string[] }

export interface FxFlags { gimmicks: boolean; clouds: boolean; sun: boolean; sea: boolean; shadows: boolean; particles: boolean; fps: boolean }

export interface Settings {
  level: number;
  setsMode: 1 | 3;
  turbo: boolean;
  /** Derived from `turbo` on load; never stored. */
  targetScore: number;
  devs: [Device, Device];
  playerColor: ColorName | 'random';
  botColorChoice: ColorName | 'random';
  muted: boolean;
  vibration: boolean;
  fx: FxFlags;
  mode: GameMode;
  playerNames: [string, string];
  tourFormat: 'single' | 'double';
  ballChoice: number | 'random';
  coopProf: [ProfileRef, ProfileRef];
  custom: CustomRules;
}

export interface TourPlayerSeed { name: string; color: ColorName; device: Device; profileId: ProfileRef }

export interface Streak { cur: number; best: number }

export interface Profile {
  id: string;
  name: string;
  color: ColorName;
  device: Device;
  ball: number | 'random';
  country: string;
  stats: ProfileStats;
  skin: SkinRef;
  /** Always {} on load; recomputed from stats by the achievements code. */
  ach: Record<string, number>;
}
