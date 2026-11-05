import type { Settings } from '../config/types';
import type { Daytime } from '../data/daytime';

/** Was die UI auf diesem Gerät zeigt. Die einzige Stelle, die Sichtbarkeit entscheidet (#81). */
export interface VisibleFeatures {
  skins: boolean;
  shop: boolean;
  inventory: boolean;
  achievements: boolean;
  replays: boolean;
  /** Level, XP, Gold, Level-Ring, Profil-Kopfzeile, Belohnungskarte, Level-Up-Toast. */
  progression: boolean;
  /** Zufällige Tageszeit zeigen; sonst gilt lokal das Mittagslicht des Menüs. */
  daytimeVariation: boolean;
  /** Signed-out account hint; account access and signed-in status stay visible. */
  accountNudges: boolean;
}

/** Puristen-Modus blendet nur aus; Werte laufen weiter (Entscheidung 2026-11-01). Die Sim kennt das nicht. */
export function visibleFeatures(s: Pick<Settings, 'purist'>): VisibleFeatures {
  const on = !s.purist;
  return { skins: on, shop: on, inventory: on, achievements: on, replays: on, progression: on, daytimeVariation: on, accountNudges: on };
}

/** HUD-Level je Seite; ohne sichtbaren Fortschritt `[null, null]`, damit `hudLabels` nur den Namen zeigt. */
export function shownLevels(levels: [number | null, number | null], f: Pick<VisibleFeatures, 'progression'>): [number | null, number | null] {
  return f.progression ? levels : [null, null];
}

/** Lokale Beleuchtung; die Tageszeit und ihr Pin laufen in der Session unverändert weiter. */
export function shownDaytime(daytime: Daytime, f: Pick<VisibleFeatures, 'daytimeVariation'>): Daytime {
  return f.daytimeVariation ? daytime : 'noon';
}
