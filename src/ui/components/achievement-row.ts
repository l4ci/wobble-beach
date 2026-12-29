import type { AchievementDef, OwnedCounts } from '../../data/achievements';
import type { ProfileStats } from '../../config/types';
import { achClaimed, achOpenGold, achTier, achTierGold } from '../../profile/achievements';
import { t } from '../../i18n';
import { esc } from '../dom';
import { achievementGlyph, ACH_QUESTION } from './achievement-icons';
import { GOLD_COIN } from './gold-chip';

const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';
const LOCK = '<svg class="lk" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>';

/** Best values and one-time feats: the server pays them once it has seen them itself. */
const AGAIN: readonly string[] = ['rally', 'smashgame', 'streak', 'arenas', 'houserules', 'zero', 'rematch'];
/** Playing on does not bring this gold: the server counts purchases and accepted invitations. */
const NOT_BY_PLAYING: readonly string[] = ['wardrobe', 'sets', 'invites'];
/** How to get the gold of a tier the server has not counted yet (#2937); empty where no short sentence is true. */
const laterGold = (id: string): string => NOT_BY_PLAYING.includes(id) ? '' : t(AGAIN.includes(id) ? 'screens.ach.goldAgain' : 'screens.ach.goldKeepPlaying');

/**
 * One achievement row of the approved mockup: glyph circle, tier title with tier dots, name and progress line,
 * progress bar, and a mark on the right. The mark is a check (a tier reached) or a lock (nothing yet) and carries
 * its own label, so a reached row never relies on colour alone. A hidden, undiscovered row shows a question mark.
 * Returns markup; the caller sets it inside a `.achlist`.
 *
 * With `gold` (progression visible, #1406) the progress line names the next tier's gold, and a row with unclaimed
 * tiers shows a claim button in place of the mark when `claim` is set too (not from the pause list, whose stats are
 * a running preview). The button is compact (coin and amount, so a phone row keeps its title whole); its aria-label
 * carries the full wording. It has `data-claim` with the achievement id; the screen delegates the click.
 */
export interface AchievementRowOpts { gold?: boolean; claim?: boolean; /** Server reached tier; undefined for local rewards, null while unknown. */ rewardTier?: number | null; /** Highest tier the server can pay once reached; independent of its current progress. */ payableTier?: number | null; /** Tier up to which a reported achievement pays its amount of before #2937. */ keptTier?: number; /** The server pays this profile and cannot be reached (#1346): the claim button stays, disabled, and says why. */ offline?: boolean }
export function achievementRow(ac: AchievementDef, st: ProfileStats, owned: OwnedCounts, opts: AchievementRowOpts = {}): string {
  const tier = achTier(ac, st, owned), tiers = ac.tiers, maxed = tier >= tiers.length;
  if (ac.hidden && tier === 0) {
    return `<div class="achr locked" data-ach="${ac.id}"><span class="aic">${ACH_QUESTION}</span><div class="ach-txt"><b>${t('screens.ach.hiddenTitle')}</b><small>${t('screens.ach.hiddenSub')}</small></div><span class="mark" role="img" aria-label="${t('screens.ach.markLocked')}">${LOCK}</span></div>`;
  }
  const v = ac.val(st, owned), f = ac.fmt ?? ((x: number) => x);
  const last = tiers[tiers.length - 1], next = tiers[tier] ?? last, prev = tier > 0 ? tiers[tier - 1] : undefined;
  const nextN = next?.[0] ?? 0, prevN = prev?.[0] ?? 0;
  const pct = maxed ? 100 : Math.min(100, Math.round(100 * (v - prevN) / (nextN - prevN)));
  const title = (prev ?? tiers[0])?.[1] ?? '';
  const payableTier = opts.payableTier === undefined ? opts.rewardTier : opts.payableTier;
  // A tier claimed before the server started its own count (#2937), or by another profile of the account, pays nothing again.
  const nextClaimed = tier + 1 <= achClaimed(ac, st);
  const nextGold = opts.gold && !maxed && !nextClaimed && (payableTier === undefined || (payableTier !== null && tier + 1 <= payableTier)) ? achTierGold(ac, tier + 1, opts.keptTier) : 0;
  const progress = maxed ? t('screens.ach.maxed', { value: f(v) }) : `${f(v)} / ${f(nextN)}`;
  // The next tier's gold: coin and amount drawn, the screen reader hears "N gold" instead (#1406).
  const tierGold = nextGold > 0 ? `<span class="ach-piece"><span class="line-sep"> · </span><span class="ach-gold"><span aria-hidden="true">+${nextGold}</span>${GOLD_COIN}<span class="sr-only">${esc(t('screens.common.gold', { n: nextGold }))}</span></span></span>` : '';
  const dots = tiers.length > 1
    ? `<span class="pips" role="img" aria-label="${t('screens.ach.tierOf', { n: tier, total: tiers.length })}">${tiers.map((_, k) => `<i${k < tier ? ' class="on"' : ''}></i>`).join('')}</span>`
    : '';
  const bar = maxed ? '' : `<div class="pbar" role="img" aria-label="${t('screens.ach.progress', { pct })}"><i style="width:${pct}%"></i></div>`;
  const reached = tier > 0;
  const open = opts.gold && opts.claim ? achOpenGold(ac, st, owned, opts.rewardTier, opts.keptTier) : 0;
  // Tiers unlocked here that are neither claimed nor reached on the server: their gold comes when its count gets there, or never (#2937).
  const settled = opts.rewardTier == null ? tier : Math.max(opts.rewardTier, achClaimed(ac, st));
  const waits = opts.gold && tier > settled && payableTier != null && settled < payableTier;
  const noGold = opts.gold && !waits && (tier > settled || (!maxed && (nextClaimed || (payableTier != null && tier + 1 > payableTier))));
  const pending = waits ? laterGold(ac.id) : opts.gold && opts.claim && opts.rewardTier === null && tier > achClaimed(ac, st) ? t(opts.offline ? 'screens.shop.needsConnection' : 'screens.ach.checking') : '';
  const rewardNote = noGold ? `<span class="ach-piece"><span class="line-sep"> · </span><span class="ach-no-gold">${esc(t('screens.ach.noGold'))}</span></span>`
    : pending ? `<span class="ach-piece"><span class="line-sep"> · </span><span class="ach-reward-pending">${esc(pending)}</span></span>` : '';
  // Prefer the break before the next tier; oversized phrases can still wrap inside the column (#1897).
  const progressPart = `<span class="ach-part"><span class="ach-piece">${esc(ac.name)}</span><span class="ach-piece"><span class="line-sep"> · </span>${esc(progress)}</span>${maxed ? rewardNote : ''}</span>`;
  const tierPart = maxed ? '' : ` <span class="ach-part"><span class="ach-piece">→ <span class="ach-tier-name">${esc(next?.[1] ?? '')}</span></span>${tierGold}${rewardNote}</span>`;
  const end = open > 0
    ? `<button type="button" class="ach-claim" data-claim="${ac.id}"${opts.offline ? ` disabled title="${esc(t('screens.shop.needsConnection'))}"` : ''} aria-label="${esc(t('screens.ach.claimAria', { gold: open, name: ac.name }) + (opts.offline ? `. ${t('screens.shop.needsConnection')}` : ''))}">${GOLD_COIN}<span aria-hidden="true">${open}</span></button>`
    : `<span class="mark" role="img" aria-label="${t(reached ? 'screens.ach.markDone' : 'screens.ach.markLocked')}">${reached ? CHECK : LOCK}</span>`;
  return `<div class="achr${reached ? '' : ' locked'}${open > 0 ? ' claimable' : ''}" data-ach="${ac.id}"><span class="aic">${achievementGlyph(ac.id)}</span><div class="ach-txt"><b>${esc(title)}${dots}</b><small>${progressPart}${tierPart}</small>${!maxed && ac.notInRun ? `<small class="ach-run">${esc(t('screens.ach.notInRun'))}</small>` : ''}${bar}</div>${end}</div>`;
}

/** Own line of an unlock toast (#1406): a paying tier names its reward ready to claim; `gold` 0 adds no line. */
export function unlockToastNote(gold: number): string | undefined {
  return gold > 0 ? t('screens.ach.rewardReady', { gold }) : undefined;
}
