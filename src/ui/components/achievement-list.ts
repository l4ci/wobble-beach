import type { Profile } from '../../config/types';
import type { ProfileActions, SessionQuery, SessionView, UiContext } from '../context';
import type { EconomyPorts } from '../contracts/economy';
import { ACH, ownedCounts, type AchievementDef } from '../../data/achievements';
import { achTier, filterAchievements, recentFirst, type AchFilter } from '../../profile/achievements';
import type { JoinedRewards } from '../../profile/server-achievements';
import { asServerCounts } from '../../profile/server-counts';
import type { RecentUnlocks } from '../../profile/recent-unlocks';
import { t } from '../../i18n';
import { $, closestTarget, esc } from '../dom';
import { achievementRow } from './achievement-row';
import { emptyKey, emptyState, paintEmptyStates } from './empty-state';

/** Options of the filter with their labels, All first (the default on every opening). */
const ACH_FILTERS = [['all', 'screens.ach.filterAll'], ['done', 'screens.ach.filterDone'], ['progress', 'screens.ach.filterProgress'], ['locked', 'screens.ach.filterLocked']] as const satisfies readonly (readonly [AchFilter, string])[];

/** The markup of the list; the owner puts it in its panel and calls `applyI18n`. */
export const ACHIEVEMENT_LIST_HTML = `<div class="ach-head"><select id="pf-achfilter" data-i18n-aria-label="screens.ach.filterLabel"></select><span id="pf-achcount"></span></div>
        <div id="pf-ach" class="achlist menu-card"></div>
        <div id="pf-achempty" hidden></div>`;

/** The slice of `UiContext` the list reads. */
export interface AchievementListPorts {
  achievementRewards?: UiContext['achievementRewards'];
  /** The server's economy (#1346): offline, the claim buttons are disabled; live, the server pays them. */
  cloud?: { economy?: Pick<EconomyPorts, 'mode'> } | null;
  query: Pick<SessionQuery, 'features'>;
  session: Pick<SessionView, 'stats'>;
  /** Achievements reached this page session; only used over the pause list. */
  recentUnlocks?: Pick<RecentUnlocks, 'ids'>;
  /** Stored stats plus the running game; read only over the pause list. */
  statsPreview?: UiContext['statsPreview'];
  /** Pays an achievement's open tiers (#1406); absent means rows show no claim button. */
  profileActions?: Pick<ProfileActions, 'claimAchievement'>;
}
export interface AchievementListOptions {
  profile(): Profile | null;
  /** Over a paused match: a running preview without claims. */
  pause(): boolean;
  /** Repaints the owner after a claim, this list included. */
  repaint(): void;
}

/** The achievements with their filter, order and claims. The owner shows the list and calls `render` while it is visible. */
export function mountAchievementList(ctx: AchievementListPorts, options: AchievementListOptions) {
  let achFilter: AchFilter = 'all';
  let order: readonly AchievementDef[] | null = null, orderReady = false;
  /** The shared server tiers (#1950): undefined while the economy is local, null while unknown. */
  const rewardTiers = (id: string): JoinedRewards | null | undefined => ctx.achievementRewards?.tiers(id);
  const filterSel = $<HTMLSelectElement>('pf-achfilter');
  let drawnEmpty = '';
  $('pf-achempty').addEventListener('click', e => {
    if (!closestTarget(e, '#pf-achall')) return;
    achFilter = 'all'; render(); filterSel.focus();
  });

  /** The filter options in the current language; the chosen filter stays selected. */
  function renderFilter(): void {
    filterSel.innerHTML = '';
    for (const [f, key] of ACH_FILTERS) filterSel.add(new Option(t(key), f, false, f === achFilter));
  }
  const claims = (): HTMLButtonElement[] => [...$('pf-ach').querySelectorAll<HTMLButtonElement>('button[data-claim]')];
  /** The achievement whose claim button has the focus. */
  const focusedClaim = (): string | undefined => claims().find(b => b === document.activeElement)?.dataset.claim;
  function render(): void {
    const profile = options.profile();
    if (!profile) return;
    // Reads once per scope while open: a new account, profile or economy mode, or a failed read, reads again.
    ctx.achievementRewards?.load(profile.id);
    const tiers = rewardTiers(profile.id), pause = options.pause();
    const local = (pause ? ctx.statsPreview?.running(profile.id) : null) ?? ctx.session.stats[profile.id];
    // The achievements show the server's own counts where it pays by them (#2937); the statistics on My profile stay this device's.
    const st = asServerCounts(local, tiers);
    const owned = ownedCounts(profile.inventory);
    const total = ACH.reduce((x, ac) => x + ac.tiers.length, 0), got = ACH.reduce((x, ac) => x + achTier(ac, st, owned), 0);
    $('pf-achcount').textContent = t('screens.profile.stages', { got, total });
    // Freeze the opening order through claims and refreshes. The first known server reply finalizes an online opening.
    if (!order || (!orderReady && tiers !== null)) {
      const recent = pause ? ctx.recentUnlocks?.ids(profile.id) ?? [] : [];
      order = recentFirst(ACH, recent, st, owned, tiers === null ? null : tiers?.tiers);
      orderReady = tiers !== null;
    }
    const shown = filterAchievements(order, achFilter, st, owned);
    // Claims pay from stored stats; the pause list shows a running preview, so it never offers one.
    const rowOpts = { gold: ctx.query.features.progression, claim: !pause && !!ctx.profileActions, offline: ctx.cloud?.economy?.mode?.(profile.id) === 'offline' };
    const focused = focusedClaim();   // the new markup replaces every claim button: the focus stays on the same achievement
    $('pf-ach').innerHTML = shown.map(ac => {
      const reward = tiers === undefined ? {} : { rewardTier: tiers === null ? null : tiers.tiers[ac.id] ?? 0, payableTier: tiers === null ? null : tiers.payableTiers[ac.id] ?? 0, keptTier: tiers?.kept?.[ac.id] };
      return achievementRow(ac, st, owned, { ...rowOpts, ...reward });
    }).join('');
    if (focused) claims().find(b => b.dataset.claim === focused)?.focus();
    $('pf-ach').hidden = shown.length === 0;
    const empty = $('pf-achempty');
    empty.hidden = shown.length > 0;
    // Written only while the filter finds nothing; a repaint keeps the focus on "Show all".
    const emptyHtml = shown.length ? '' : emptyState({ scene: 'search', title: t('empty.filter.title'), text: t('screens.ach.filterEmpty'), textClass: 'ach-empty', live: true,
      action: `<button type="button" class="btn primary" id="pf-achall">${esc(t('empty.filter.showAll'))}</button>` });
    const emptyNow = emptyKey(emptyHtml, profile, ctx.query.features.skins);
    if (drawnEmpty !== emptyNow) {
      drawnEmpty = emptyNow; empty.innerHTML = emptyHtml;
      paintEmptyStates(empty, profile, ctx.query.features.skins);
    }
    renderFilter();
  }
  /** A new opening: all rows in a fresh order, which wait for a fresh reply of the server. */
  function reset(): void {
    achFilter = 'all'; order = null; orderReady = false;
    const profile = options.profile();
    if (profile) ctx.achievementRewards?.load(profile.id, 'reset');
  }
  filterSel.addEventListener('change', () => { achFilter = filterSel.value as AchFilter; render(); });
  /** One delegated handler for every claim button. The pressed button leaves with the re-render, so a focused one hands focus to the claim button now in its place, else the one before it, else the filter. A player who moved the focus meanwhile keeps it. */
  $('pf-ach').addEventListener('click', e => {
    const btn = closestTarget<HTMLButtonElement>(e, 'button[data-claim]'), id = btn?.dataset.claim, profile = options.profile();
    if (!btn || !id || !profile || options.pause() || !ctx.profileActions) return;
    const at = claims().indexOf(btn), hadFocus = document.activeElement === btn;
    const done = (): void => {
      // A repaint before the answer replaces the pressed button: the focus is on its new copy, or on the body when that claim is gone.
      const focused = document.activeElement, untouched = focused === btn || focusedClaim() === id || (!btn.isConnected && focused === document.body);
      options.repaint();
      if (hadFocus && untouched) { const left = claims(); (left[at] ?? left[at - 1] ?? filterSel).focus(); }
    };
    // A live profile claims through the server: the answer comes later (#1346); a local claim answers at once.
    const tiers = rewardTiers(profile.id);
    const paid = ctx.profileActions.claimAchievement(id, tiers === undefined ? undefined : tiers?.tiers[id] ?? 0);
    if (typeof paid === 'number') done(); else void paid.then(done);
  });
  return { render, reset };
}
