import type { AchievementDef, OwnedCounts } from '../../data/achievements';
import type { ProfileStats } from '../../config/types';
import { achClaimed, achOpenGold, achTier, achTierGold } from '../../profile/achievements';
import { getLang, t } from '../../i18n';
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
 * One achievement row (#3255, #3319): the glyph, then the name with its tier stars, what the next level asks for (the
 * achievement and its count) and the progress bar, and on the right the share of the next level, the claim button, or a check
 * once every tier is reached; a complete row names its value instead of the description and the bar. A press on the row opens
 * what the closed row does not show: the next level and its reward, or for a complete row what was counted. A row with nothing
 * behind it has no press target. A hidden, undiscovered row only says that it exists.
 * Returns markup; the caller puts it inside a `.achlist` and opens the detail.
 *
 * With `gold` (progression visible, #1406) the detail names the next tier's gold, and a row with unclaimed tiers shows a
 * claim button when `claim` is set too (not from the pause list, whose stats are a running preview). It has `data-claim`
 * with the achievement id; the list delegates the click.
 */
export interface AchievementRowOpts { gold?: boolean; claim?: boolean; /** Server reached tier; undefined for local rewards, null while unknown. */ rewardTier?: number | null; /** Highest tier the server can pay once reached; independent of its current progress. */ payableTier?: number | null; /** Tier up to which a reported achievement pays its amount of before #2937. */ keptTier?: number; /** The server pays this profile and cannot be reached (#1346): the claim button stays, disabled, and says why. */ offline?: boolean }
export function achievementRow(ac: AchievementDef, st: ProfileStats, owned: OwnedCounts, opts: AchievementRowOpts = {}): string {
  const tier = achTier(ac, st, owned), tiers = ac.tiers, maxed = tier >= tiers.length;
  if (ac.hidden && tier === 0) {
    return `<div class="achr locked is-hidden" data-ach="${ac.id}"><div class="ach-main"><span class="aic">${ACH_QUESTION}</span><div class="ach-txt"><b>${t('screens.ach.hiddenTitle')}</b><small>${t('screens.ach.hiddenSub')}</small></div><span class="mark" role="img" aria-label="${t('screens.ach.markLocked')}">${LOCK}</span></div></div>`;
  }
  const v = ac.val(st, owned), f = ac.fmt ?? ((x: number) => x);
  const last = tiers[tiers.length - 1], next = tiers[tier] ?? last, prev = tier > 0 ? tiers[tier - 1] : undefined;
  const nextN = next?.[0] ?? 0, prevN = prev?.[0] ?? 0;
  const pct = maxed ? 100 : Math.max(0, Math.min(100, Math.round(100 * (v - prevN) / (nextN - prevN))));
  const title = (prev ?? tiers[0])?.[1] ?? '';
  const payableTier = opts.payableTier === undefined ? opts.rewardTier : opts.payableTier;
  // A tier claimed before the server started its own count (#2937), or by another profile of the account, pays nothing again.
  const nextClaimed = tier + 1 <= achClaimed(ac, st);
  const nextGold = opts.gold && !maxed && !nextClaimed && (payableTier === undefined || (payableTier !== null && tier + 1 <= payableTier)) ? achTierGold(ac, tier + 1, opts.keptTier) : 0;
  const progress = maxed ? t('screens.ach.maxed', { value: f(v) }) : `${f(v)} / ${f(nextN)}`;
  // A separator stands between two phrases of a detail line, never before the first one.
  const piece = (html: string, first = false): string => `<span class="ach-piece">${first ? '' : '<span class="line-sep"> · </span>'}${html}</span>`;
  // At the first level the next title is the row's own name: the detail starts with the reward.
  const named = tier > 0;
  // The next tier's gold: coin and amount drawn, the screen reader hears "N gold" instead (#1406).
  const tierGold = nextGold > 0 ? piece(`<span class="ach-gold">${GOLD_COIN}<span aria-hidden="true">+${nextGold}</span><span class="sr-only">${esc(t('screens.common.gold', { n: nextGold }))}</span></span>`, !named) : '';
  const stars = tiers.length > 1
    ? `<span class="pips" role="img" aria-label="${t('screens.ach.tierOf', { n: tier, total: tiers.length })}">${tiers.map((_, k) => `<i${k < tier ? ' class="on"' : ''}></i>`).join('')}</span>`
    : '';
  const open = opts.gold && opts.claim ? achOpenGold(ac, st, owned, opts.rewardTier, opts.keptTier) : 0;
  // Tiers unlocked here that are neither claimed nor reached on the server: their gold comes when its count gets there, or never (#2937).
  const settled = opts.rewardTier == null ? tier : Math.max(opts.rewardTier, achClaimed(ac, st));
  const waits = opts.gold && tier > settled && payableTier != null && settled < payableTier;
  const noGold = opts.gold && !waits && (tier > settled || (!maxed && (nextClaimed || (payableTier != null && tier + 1 > payableTier))));
  // The server's levels are unknown: a reached level has no button, and the closed row says why.
  const unknown = opts.gold && opts.claim && opts.rewardTier === null && tier > achClaimed(ac, st)
    ? `<span class="ach-reward-pending">${esc(t(opts.offline ? 'screens.shop.needsConnection' : 'screens.ach.checking'))}</span>` : '';
  const pending = waits ? laterGold(ac.id) : '';
  const alone = !maxed && !named && !tierGold;
  const rewardNote = noGold ? piece(`<span class="ach-no-gold">${esc(t('screens.ach.noGold'))}</span>`, alone)
    : pending ? piece(`<span class="ach-reward-pending">${esc(pending)}</span>`, alone) : '';
  // Prefer the break before the count or the reward; oversized phrases can still wrap inside the column (#1897).
  const part = (html: string): string => html ? `<span class="ach-part">${html}</span>` : '';
  const desc = maxed ? '' : `<small class="ach-desc">${part(piece(esc(ac.name), true) + piece(esc(progress)))}</small>`;
  const behind = maxed ? part(piece(esc(ac.name), true) + rewardNote)
    : part((named ? `<span class="ach-piece">→ <span class="ach-tier-name">${esc(next?.[1] ?? '')}</span></span>` : '') + tierGold + rewardNote);
  const runNote = !maxed && ac.notInRun ? `<small class="ach-run">${esc(t('screens.ach.notInRun'))}</small>` : '';
  const end = open > 0
    ? `<button type="button" class="ach-claim" data-claim="${ac.id}"${opts.offline ? ` disabled title="${esc(t('screens.shop.needsConnection'))}"` : ''} aria-label="${esc(t('screens.ach.claimAria', { gold: open, name: ac.name }) + (opts.offline ? `. ${t('screens.shop.needsConnection')}` : ''))}">${GOLD_COIN}<span aria-hidden="true">${open}</span></button>`
    : maxed ? `<span class="mark" role="img" aria-label="${t('screens.ach.markDone')}">${CHECK}</span>`
    : `<span class="ach-pct" aria-hidden="true">${esc((pct / 100).toLocaleString(getLang(), { style: 'percent', maximumFractionDigits: 0 }))}</span>`;
  // Every tier reached: the count takes the place of the bar and the row is quiet.
  const line = maxed ? `<small>${esc(progress)}</small>` : `<span class="pbar" role="img" aria-label="${t('screens.ach.progress', { pct })}"><i style="width:${pct}%"></i></span>`;
  const more = `ach-more-${ac.id}`, name = `ach-name-${ac.id}`;
  const opens = !!(behind || runNote);
  const hit = opens ? `<button type="button" class="ach-hit" data-ach-toggle="${ac.id}" aria-expanded="false" aria-controls="${more}" aria-labelledby="${name}"></button>` : '';
  const detail = opens ? `<div class="ach-more" id="${more}" hidden>${behind ? `<small>${behind}</small>` : ''}${runNote}</div>` : '';
  return `<div class="achr${tier > 0 ? '' : ' locked'}${open > 0 ? ' claimable' : maxed ? ' is-max' : ''}" data-ach="${ac.id}"><div class="ach-main">${hit}<span class="aic">${achievementGlyph(ac.id)}</span><div class="ach-txt"><b id="${name}">${esc(title)}${stars}</b>${desc}${line}${unknown}</div>${end}</div>${detail}</div>`;
}
