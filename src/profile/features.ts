import type { Settings } from '../storage/types';

/** Was die UI auf diesem Gerät zeigt. Die einzige Stelle, die Sichtbarkeit entscheidet (#81). */
export interface VisibleFeatures {
  skins: boolean;
  shop: boolean;
  inventory: boolean;
  achievements: boolean;
  /** Level, XP, Gold, Level-Ring, Profil-Kopfzeile, Belohnungskarte, Level-Up-Toast. */
  progression: boolean;
}

/** Puristen-Modus blendet nur aus; Werte laufen weiter (Entscheidung 2026-11-01). Die Sim kennt das nicht. */
export function visibleFeatures(s: Pick<Settings, 'purist'>): VisibleFeatures {
  const on = !s.purist;
  return { skins: on, shop: on, inventory: on, achievements: on, progression: on };
}

/** HUD-Level je Seite; ohne sichtbaren Fortschritt `[null, null]`, damit `hudLabels` nur den Namen zeigt. */
export function shownLevels(levels: [number | null, number | null], f: Pick<VisibleFeatures, 'progression'>): [number | null, number | null] {
  return f.progression ? levels : [null, null];
}
