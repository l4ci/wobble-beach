import { ACH } from '../data/achievements';
import type { AchievementDef, ProfileStats } from '../data/achievements';
import type { Profile } from '../storage/types';

export interface AchievementUnlock { id: string; tier: number; title: string; icon: string; sub: string; profileName?: string }

export function achTier(a: AchievementDef, st: ProfileStats): number {
  let t = 0;
  const v = a.val(st);
  for (const [n] of a.tiers) if (v >= n) t++;
  return t;
}

/** Writes reached tiers to p.ach; returns newly reached tiers in legacy order. No toast, no save. */
export function checkAchievements(p: Profile, withName: boolean): AchievementUnlock[] {
  const out: AchievementUnlock[] = [];
  for (const a of ACH) {
    const reached = achTier(a, p.stats), had = Number(p.ach[a.id]) || 0;
    if (reached <= had) continue;
    p.ach[a.id] = reached;
    for (let t = had; t < reached; t++) {
      const [threshold, title] = a.tiers[t];
      const who = withName ? p.name + ' · ' : '';
      const sub = who + (a.hidden ? 'Geheimer Erfolg freigeschaltet' : `${a.name} · ${threshold >= 3600 && a.fmt ? a.fmt(threshold) : threshold}`);
      out.push({ id: a.id, tier: t + 1, title, icon: a.ic, sub, ...(withName ? { profileName: p.name } : {}) });
    }
  }
  return out;
}
