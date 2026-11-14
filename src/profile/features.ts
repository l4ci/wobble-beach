import type { Settings } from '../config/types';
import type { Daytime } from '../data/daytime';

/** Was die UI auf diesem Gerät zeigt. Die einzige Stelle, die Sichtbarkeit entscheidet (#81). */
export interface VisibleFeatures {
  /** Quest presentation only; assignment and payouts continue in Purist. */
  quests: boolean;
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
  /** Emoji reactions: triggers, touch button, sends, incoming bubbles and bot reactions. Presentation only, never in the sim. */
  reactions: boolean;
}

/** Puristen-Modus blendet nur aus; Werte laufen weiter (Entscheidung 2026-11-01). Die Sim kennt das nicht. */
export function visibleFeatures(s: Pick<Settings, 'purist'>): VisibleFeatures {
  const on = !s.purist;
  return { quests: on, skins: on, shop: on, inventory: on, achievements: on, replays: on, progression: on, daytimeVariation: on, accountNudges: on, reactions: on };
}

/** Lokale Beleuchtung; die Tageszeit und ihr Pin laufen in der Session unverändert weiter. */
export function shownDaytime(daytime: Daytime, f: Pick<VisibleFeatures, 'daytimeVariation'>): Daytime {
  return f.daytimeVariation ? daytime : 'noon';
}
