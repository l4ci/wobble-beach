import type { AchievementDef, OwnedCounts } from '../../data/achievements';
import type { ProfileStats } from '../../config/types';
import { achTier } from '../../profile/achievements';
import { t } from '../../i18n';
import { esc } from '../dom';
import { achievementGlyph, ACH_QUESTION } from './achievement-icons';

const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';
const LOCK = '<svg class="lk" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>';

/**
 * One achievement row of the approved mockup: glyph circle, tier title with tier dots, name and progress line,
 * progress bar, and a mark on the right. The mark is a check (a tier reached) or a lock (nothing yet) and carries
 * its own label, so a reached row never relies on colour alone. A hidden, undiscovered row shows a question mark.
 * Returns markup; the caller sets it inside a `.achlist`.
 */
export function achievementRow(ac: AchievementDef, st: ProfileStats, owned: OwnedCounts): string {
  const tier = achTier(ac, st, owned), tiers = ac.tiers, maxed = tier >= tiers.length;
  if (ac.hidden && tier === 0) {
    return `<div class="achr locked" data-ach="${ac.id}"><span class="aic">${ACH_QUESTION}</span><div class="ach-txt"><b>${t('screens.ach.hiddenTitle')}</b><small>${t('screens.ach.hiddenSub')}</small></div><span class="mark" role="img" aria-label="${t('screens.ach.markLocked')}">${LOCK}</span></div>`;
  }
  const v = ac.val(st, owned), f = ac.fmt ?? ((x: number) => x);
  const last = tiers[tiers.length - 1], next = tiers[tier] ?? last, prev = tier > 0 ? tiers[tier - 1] : undefined;
  const nextN = next?.[0] ?? 0, prevN = prev?.[0] ?? 0;
  const pct = maxed ? 100 : Math.min(100, Math.round(100 * (v - prevN) / (nextN - prevN)));
  const title = (prev ?? tiers[0])?.[1] ?? '';
  const sub = maxed ? t('screens.ach.maxed', { value: f(v) }) : `${f(v)} / ${f(nextN)} → ${next?.[1] ?? ''}`;
  const dots = tiers.length > 1
    ? `<span class="pips" role="img" aria-label="${t('screens.ach.tierOf', { n: tier, total: tiers.length })}">${tiers.map((_, k) => `<i${k < tier ? ' class="on"' : ''}></i>`).join('')}</span>`
    : '';
  const bar = maxed ? '' : `<div class="pbar" role="img" aria-label="${t('screens.ach.progress', { pct })}"><i style="width:${pct}%"></i></div>`;
  const reached = tier > 0;
  return `<div class="achr${reached ? '' : ' locked'}" data-ach="${ac.id}"><span class="aic">${achievementGlyph(ac.id)}</span><div class="ach-txt"><b>${esc(title)}${dots}</b><small>${esc(ac.name)} · ${esc(sub)}</small>${bar}</div><span class="mark" role="img" aria-label="${t(reached ? 'screens.ach.markDone' : 'screens.ach.markLocked')}">${reached ? CHECK : LOCK}</span></div>`;
}
