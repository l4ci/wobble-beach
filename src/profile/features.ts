import type { FxFlags, Settings } from '../config/types';
import type { Daytime } from '../data/daytime';

/** What the UI shows on this device. The one place that decides visibility (#81). */
export interface VisibleFeatures {
  /** Quest presentation only; assignment and payouts continue in Purist. */
  quests: boolean;
  skins: boolean;
  shop: boolean;
  inventory: boolean;
  achievements: boolean;
  replays: boolean;
  /** Level, XP, gold, level ring, profile header, reward card, level-up toast. */
  progression: boolean;
  /** Show the random time of day; else the menu's noon light applies locally. */
  daytimeVariation: boolean;
  /** Signed-out account hint; account access and signed-in status stay visible. */
  accountNudges: boolean;
  /** Emoji reactions: triggers, touch button, sends, incoming bubbles and bot reactions. Presentation only, never in the sim. */
  reactions: boolean;
  /** Decorative beach gimmicks (the `fx.gimmicks` switch). Purist turns them off without touching the stored choice. */
  gimmicks: boolean;
  /** The career (#1725): the play-screen entry, the screen and the start of a career match. Progress stays in the save. */
  career: boolean;
}

/** Purist mode only hides; values keep counting (decision 2026-11-01). The sim does not know about it. */
export function visibleFeatures(s: Pick<Settings, 'purist'>): VisibleFeatures {
  const on = !s.purist;
  return { quests: on, skins: on, shop: on, inventory: on, achievements: on, replays: on, progression: on, daytimeVariation: on, accountNudges: on, reactions: on, gimmicks: on, career: on };
}
/** The effect flags the scene runs with: the stored flags, with gimmicks forced off in Purist. The stored choice stays, so leaving Purist restores it. */
export function shownFx(fx: FxFlags, f: Pick<VisibleFeatures, 'gimmicks'>): FxFlags {
  return f.gimmicks ? fx : { ...fx, gimmicks: false };
}

/** Local lighting; the time of day and its pin carry on unchanged in the session. */
export function shownDaytime(daytime: Daytime, f: Pick<VisibleFeatures, 'daytimeVariation'>): Daytime {
  return f.daytimeVariation ? daytime : 'noon';
}
