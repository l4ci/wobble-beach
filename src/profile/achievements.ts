import { ACH } from '../data/achievements';
import type { AchievementDef } from '../data/achievements';
import type { ProfileStats } from '../storage/types';

export interface AchievementUnlock { id: string; tier: number; title: string; icon: string; sub: string; profileName?: string }

export function achTier(a: AchievementDef, st: ProfileStats): number {
  let t = 0;
  const v = a.val(st);
  for (const [n] of a.tiers) if (v >= n) t++;
  return t;
}

/** Current tier per achievement id; snapshot it before a stat mutation and diff afterwards with unlocksBetween. */
export function achTiers(st: ProfileStats): Record<string, number> {
  return Object.fromEntries(ACH.map(a => [a.id, achTier(a, st)]));
}

/** Tiers reached since the `before` snapshot, in legacy order. No toast, no save, nothing persisted. */
export function unlocksBetween(before: Record<string, number>, st: ProfileStats, name: string, withName: boolean): AchievementUnlock[] {
  const out: AchievementUnlock[] = [];
  for (const a of ACH) {
    const reached = achTier(a, st), had = Number(before[a.id]) || 0;
    for (let t = had; t < reached; t++) {
      const [threshold, title] = a.tiers[t];
      const who = withName ? name + ' · ' : '';
      const sub = who + (a.hidden ? 'Geheimer Erfolg freigeschaltet' : `${a.name} · ${threshold >= 3600 && a.fmt ? a.fmt(threshold) : threshold}`);
      out.push({ id: a.id, tier: t + 1, title, icon: a.ic, sub, ...(withName ? { profileName: name } : {}) });
    }
  }
  return out;
}
