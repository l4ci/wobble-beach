import type { Profile } from '../../config/types';
import type { ProfileActions, SessionQuery, SessionView, UiContext } from '../context';
import type { EconomyPorts } from '../contracts/economy';
import { ACH, ownedCounts, type AchievementDef } from '../../data/achievements';
import type { ProfileStats } from '../../config/types';
import { achClaimed, achOpenGold, achTier, filterAchievements, recentFirst, type AchFilter } from '../../profile/achievements';
import { serverMeasured, type JoinedRewards } from '../../profile/server-achievements';
import { asServerCounts } from '../../profile/server-counts';
import type { RecentUnlocks } from '../../profile/recent-unlocks';
import { t } from '../../i18n';
import { $, closestTarget, esc } from '../dom';
import { achievementRow } from './achievement-row';
import { emptyKey, emptyState, paintEmptyStates } from './empty-state';

/** Options of the filter with their labels, All first (the default on every opening). */
const ACH_FILTERS = [['all', 'screens.ach.filterAll'], ['done', 'screens.ach.filterDone'], ['progress', 'screens.ach.filterProgress'], ['locked', 'screens.ach.filterLocked']] as const satisfies readonly (readonly [AchFilter, string])[];

/** The markup of the list; the owner puts it in its panel and calls `applyI18n`. */
export const ACHIEVEMENT_LIST_HTML = `<div class="ach-head"><span id="pf-achcount"></span><select id="pf-achfilter" data-i18n-aria-label="screens.ach.filterLabel"></select></div>
        <div id="pf-ach" class="achlist" data-pad-rows></div>
        <div id="pf-achempty" hidden></div>
        <p id="pf-claimnote" class="ach-offline" data-i18n="screens.shop.needsConnection" hidden></p>`;

/** "Claim all" (#3255). The owner puts it into its footer; the list shows it while rewards are open. */
export const ACHIEVEMENT_CLAIM_ALL_HTML = '<button type="button" class="btn primary" id="pf-claimall" hidden></button>';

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
  /** The active profile, which a claim pays; "Claim all" stops when it changes, not when the list closes. */
  activeId(): string | null;
  /** Repaints the owner after a claim, this list included. */
  repaint(): void;
}

/** The achievements with their filter, order and claims. The owner shows the list and calls `render` while it is visible. */
export function mountAchievementList(ctx: AchievementListPorts, options: AchievementListOptions) {
  let achFilter: AchFilter = 'all';
  let order: readonly AchievementDef[] | null = null, orderReady = false;
  /** The one row whose detail is open. */
  let openRow: string | null = null;
  /** A claim is on its way: a second press asks for nothing, so no reward is requested twice. */
  let claiming = false;
  /** "Claim all" is on its way: its button and those of the rows say so. */
  let running = false;
  /** Marked, not disabled: a disabled button drops keyboard focus. */
  function markRunning(): void {
    $('pf-claimall').setAttribute('aria-disabled', String(running));
    if (running) for (const button of claims()) button.setAttribute('aria-disabled', 'true');
  }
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
  const toggles = (): HTMLButtonElement[] => [...$('pf-ach').querySelectorAll<HTMLButtonElement>('button[data-ach-toggle]')];
  function showOpenRow(): void {
    for (const button of toggles()) {
      const open = button.dataset.achToggle === openRow;
      button.setAttribute('aria-expanded', String(open));
      const detail = button.closest('[data-ach]')?.querySelector<HTMLElement>('.ach-more');
      if (detail) detail.hidden = !open;
    }
  }

  /** What the rows and "Claim all" read. */
  function read(id: string): { st: ProfileStats | undefined; tiers: JoinedRewards | null | undefined } {
    const tiers = rewardTiers(id);
    const local = (options.pause() ? ctx.statsPreview?.running(id) : null) ?? ctx.session.stats[id];
    // The achievements show the server's own counts where it pays by them (#2937); the statistics on My profile stay this device's.
    return { st: local && asServerCounts(local, tiers), tiers };
  }
  const rewardOf = (tiers: JoinedRewards | null | undefined, id: string): number | null | undefined => tiers === undefined ? undefined : tiers === null ? null : tiers.tiers[id] ?? 0;
  function render(): void {
    const profile = options.profile();
    if (!profile) return;
    // Reads once per scope while open: a new account, profile or economy mode, or a failed read, reads again.
    ctx.achievementRewards?.load(profile.id);
    const pause = options.pause(), { st, tiers } = read(profile.id);
    if (!st) return;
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
    const focusedRow = toggles().find(b => b === document.activeElement)?.dataset.achToggle;
    $('pf-ach').innerHTML = shown.map(ac => {
      const reward = tiers === undefined ? {} : { rewardTier: tiers === null ? null : tiers.tiers[ac.id] ?? 0, payableTier: tiers === null ? null : tiers.payableTiers[ac.id] ?? 0, keptTier: tiers?.kept?.[ac.id] };
      return achievementRow(ac, st, owned, { ...rowOpts, ...reward });
    }).join('');
    showOpenRow();
    if (focused) claims().find(b => b.dataset.claim === focused)?.focus();
    if (focusedRow) toggles().find(b => b.dataset.achToggle === focusedRow)?.focus();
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
    renderClaimAll(profile, st, owned, rowOpts, tiers);
  }
  /** The achievements whose reward is open, whatever the filter shows. */
  const openRewards = (st: ProfileStats, owned: ReturnType<typeof ownedCounts>, tiers: JoinedRewards | null | undefined): readonly AchievementDef[] =>
    ACH.filter(ac => !(ac.hidden && achTier(ac, st, owned) === 0) && achOpenGold(ac, st, owned, rewardOf(tiers, ac.id), tiers?.kept?.[ac.id]) > 0);
  function renderClaimAll(profile: Profile, st: ProfileStats, owned: ReturnType<typeof ownedCounts>, opts: { gold: boolean; claim: boolean; offline: boolean }, tiers: JoinedRewards | null | undefined): void {
    const button = $<HTMLButtonElement>('pf-claimall');
    const n = opts.gold && opts.claim && profile.id === options.activeId() ? openRewards(st, owned, tiers).length : 0;
    button.hidden = n === 0;
    button.disabled = opts.offline;
    if (n) button.textContent = t('screens.ach.claimAll', { n });
    $('pf-claimnote').hidden = !(n && opts.offline);
    markRunning();
  }
  /**
   * Claims every open reward, one after the other: the economy takes one command at a time. Each goes the way of the row's
   * button. The first claim that is not booked ends the run, with the one notice of that claim; it stays open and keeps its
   * request, so the next press books it once.
   */
  async function claimAll(): Promise<void> {
    const profile = options.profile(), actions = ctx.profileActions;
    if (claiming || !profile || options.pause() || !actions || profile.id !== options.activeId()) return;
    const { st, tiers } = read(profile.id);
    if (!st) return;
    const owned = ownedCounts(profile.inventory);
    // The tiers of the press: a claim can drop the server reply while the others still wait.
    const queue = openRewards(st, owned, tiers).map(ac => ({ ac, tier: tiers === undefined ? undefined : tiers?.tiers[ac.id] ?? 0 }));
    /** The economy records the claimed tier only for what is booked, and asks nothing where this device has not reached it. */
    const booked = (ac: AchievementDef, tier: number | undefined): boolean => {
      const stored = ctx.session.stats[profile.id];
      if (!stored) return false;
      const here = achTier(ac, stored, owned);
      const reached = tier === undefined ? here : serverMeasured(ac.id) ? tier : Math.min(here, tier);
      return achClaimed(ac, stored) >= reached;
    };
    const button = $('pf-claimall'), hadFocus = document.activeElement === button;
    claiming = running = true;
    markRunning();
    try {
      for (const { ac, tier } of queue) {
        if (options.activeId() !== profile.id) break;
        const paid = actions.claimAchievement(ac.id, tier);
        // A local claim answers at once and is painted with the others at the end.
        if (typeof paid !== 'number') { await paid; options.repaint(); }
        if (!booked(ac, tier)) break;
      }
    } finally {
      claiming = running = false;
      options.repaint();
      // Only a focus that stayed on the pressed button, or on nothing, moves on with the button gone.
      const focused = document.activeElement;
      if (hadFocus && button.hidden && (!focused || focused === button || focused === document.body)) filterSel.focus();
    }
  }
  $('pf-claimall').addEventListener('click', () => { void claimAll(); });
  /** A new opening: all rows in a fresh order, which wait for a fresh reply of the server. */
  function reset(): void {
    achFilter = 'all'; order = null; orderReady = false; openRow = null;
    const profile = options.profile();
    if (profile) ctx.achievementRewards?.load(profile.id, 'reset');
  }
  filterSel.addEventListener('change', () => { achFilter = filterSel.value as AchFilter; render(); });
  /** One delegated handler for every claim button. The pressed button leaves with the re-render, so a focused one hands focus to the claim button now in its place, else the one before it, else the filter. A player who moved the focus meanwhile keeps it. */
  $('pf-ach').addEventListener('click', e => {
    const toggle = closestTarget<HTMLButtonElement>(e, 'button[data-ach-toggle]')?.dataset.achToggle;
    if (toggle) { openRow = openRow === toggle ? null : toggle; showOpenRow(); return; }
    const btn = closestTarget<HTMLButtonElement>(e, 'button[data-claim]'), id = btn?.dataset.claim, profile = options.profile();
    if (claiming || !btn || !id || !profile || options.pause() || !ctx.profileActions) return;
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
    if (typeof paid === 'number') { done(); return; }
    claiming = true;
    void paid.finally(() => { claiming = false; }).then(done);
  });
  return { render, reset };
}
