import type { ProfileActions, SessionQuery, SessionView, UiContext } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import { ACH, ownedCounts, type AchievementDef } from '../../data/achievements';
import { achTier, filterAchievements, recentFirst, type AchFilter } from '../../profile/achievements';
import type { JoinedRewards } from '../../profile/server-achievements';
import { asServerCounts } from '../../profile/server-counts';
import type { RecentUnlocks } from '../../profile/recent-unlocks';
import { $, closestTarget } from '../dom';
import { closeButton } from '../components/close-button';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import type { EconomyPorts } from '../contracts/economy';
import { achievementRow } from '../components/achievement-row';
import { tabRow } from '../components/tab-row';
import { t } from '../../i18n';
import { paintBeachPictures } from '../components/beach-picture';
import { hasStats, statsEmptyHtml, statsOverviewHtml } from '../components/stats-overview';
import { COLORS } from '../../data/colors';
import type { Profile, ProfileStats } from '../../config/types';
import { STATS_DEF } from './defs';

const HTML = `<div id="m-stats" class="cv" hidden>
      <div id="st-tabs"></div>
      <div class="sect" data-sec="stats" id="st-pane-stats">
        <div id="pf-stats"></div>
      </div>
      <div class="sect" data-sec="ach" id="st-pane-ach" hidden>
        <div class="ach-head"><select id="pf-achfilter" data-i18n-aria-label="screens.ach.filterLabel"></select><span id="pf-achcount"></span></div>
        <div id="pf-ach" class="achlist"></div>
        <p id="pf-achempty" class="ach-empty" data-i18n="screens.ach.filterEmpty" hidden></p>
      </div>
      ${closeButton('st-back', 'screens.common.close')}
    </div>`;

export { STATS_DEF } from './defs';

export type StatsTab = 'stats' | 'ach';
/** Options of the achievements filter with their labels, All first (the default on every opening). */
const ACH_FILTERS = [['all', 'screens.ach.filterAll'], ['done', 'screens.ach.filterDone'], ['progress', 'screens.ach.filterProgress'], ['locked', 'screens.ach.filterLocked']] as const satisfies readonly (readonly [AchFilter, string])[];
/**
 * Who opened the screen (#2325 T4): `menu` is the home Achievements entry and shows Achievements only; `card` is "All my statistics"
 * on the own profile card and shows the statistics only; `pause` keeps both tabs over the running match.
 */
export type StatsFrom = 'menu' | 'pause' | 'card';
/** The pane an opening from `from` may show: the one it was opened for, both from the pause list. */
export const statsTabFor = (from: StatsFrom, tab: StatsTab): StatsTab => (from === 'card' ? 'stats' : tab);

export interface StatsHandle extends ScreenHandle {
  show(from: StatsFrom, tab: StatsTab): void;
  setTab(tab: StatsTab): void;
  tab(): StatsTab;
  /** Who opened the screen; "Close" returns there. */
  from(): StatsFrom;
  onTabChange?: (tab: StatsTab) => void;
  /** Close cleanup when a route leaves the screen without its button. */
  leave(): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface StatsPorts {
  achievementRewards?: UiContext['achievementRewards'];
  /** The server's economy (#1346): offline, the claim buttons are disabled; live, the server pays them. */
  cloud?: { economy?: Pick<EconomyPorts, 'mode'> } | null;
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'title' | 'to'>;
  query: Pick<SessionQuery, 'features'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
  /** Achievements reached this page session; only used when opened from pause. */
  recentUnlocks?: Pick<RecentUnlocks, 'ids'>;
  /** Stored stats plus the running game; read only when opened from the pause list. */
  statsPreview?: UiContext['statsPreview'];
  /** Pays an achievement's open tiers (#1406); absent means rows show no claim button. */
  profileActions?: Pick<ProfileActions, 'claimAchievement'>;
}

/** Statistics and achievements of the active profile as their own view: yellow title instead of a header, returns to the opener. */
export function mountStats(root: HTMLElement, ctx: StatsPorts, back: (from: StatsFrom) => void): StatsHandle {
  const el = insertCard(root, STATS_DEF.id, HTML);
  const s = ctx.session;
  let tab: StatsTab = 'stats', statsFrom: StatsFrom = 'menu', achFilter: AchFilter = 'all';
  let achievementOrder: readonly AchievementDef[] | null = null, orderReady = false;
  /** The shared server tiers (#1950): undefined while the economy is local, null while unknown. */
  const rewardTiers = (): JoinedRewards | null | undefined => s.profile ? ctx.achievementRewards?.tiers(s.profile.id) : undefined;
  // A reply lands, possibly read for the menu: repaint the open screen.
  ctx.achievementRewards?.subscribe(() => { if (!el.hidden) render(); });
  const filterSel = $<HTMLSelectElement>('pf-achfilter');

  function renderTitle(): void {
    if (!el.hidden) setCardTitle(t(tab === 'stats' ? 'screens.title.stats' : 'screens.title.achievements'));
  }
  /** The tab row only over the pause list (#2325 T4); the Erfolge tab exists only with achievements (not in purist mode). */
  function renderTabs(): void {
    $('st-tabs').hidden = statsFrom !== 'pause';
    const tabs = [
      { id: 'stats', label: t('screens.profile.tabStats'), controls: 'st-pane-stats', elId: 'st-tab-stats' },
      ...(ctx.query.features.achievements ? [{ id: 'ach', label: t('screens.profile.tabAch'), controls: 'st-pane-ach', elId: 'st-tab-ach' }] : []),
    ];
    tabRow($('st-tabs'), tabs, tab, id => setTab(id as StatsTab));
  }
  /** The filter options in the current language; the chosen filter stays selected. */
  function renderFilter(): void {
    filterSel.innerHTML = '';
    for (const [f, key] of ACH_FILTERS) filterSel.add(new Option(t(key), f, false, f === achFilter));
  }
  const claims = (): HTMLButtonElement[] => [...$('pf-ach').querySelectorAll<HTMLButtonElement>('button[data-claim]')];
  /** The achievement whose claim button has the focus. */
  const focusedClaim = (): string | undefined => claims().find(b => b === document.activeElement)?.dataset.claim;
  let shownStats = '', figures: ResizeObserver | null = null;
  /** Identical markup and look keep their nodes and their drawn pictures (a claim or a server read renders the screen again). */
  function renderStats(profile: Profile, st: ProfileStats): void {
    const played = hasStats(st), html = played ? statsOverviewHtml(st) : statsEmptyHtml(statsFrom !== 'pause');
    const look = { skin: profile.skin, fill: COLORS[profile.color][0], face: played ? 'cheer' : 'neutral', side: 0, colorEffects: ctx.query.features.skins } as const;
    const key = JSON.stringify([html, look]);
    if (key === shownStats) return;
    shownStats = key;
    figures?.disconnect();
    $('pf-stats').innerHTML = html;
    figures = paintBeachPictures($('pf-stats'), [look]);
  }
  function render(): void {
    const profile = s.profile;
    if (!profile) return;
    // Reads once per scope while open: a new account, profile or economy mode, or a failed read, reads again.
    if (!el.hidden) ctx.achievementRewards?.load(profile.id);
    const tiers = rewardTiers();
    const local = (statsFrom === 'pause' ? ctx.statsPreview?.running(profile.id) : null) ?? s.stats[profile.id];
    renderStats(profile, local);
    // The achievements show the server's own counts where it pays by them (#2937); the statistics stay this device's.
    const st = asServerCounts(local, tiers);
    renderTabs();
    const owned = ownedCounts(profile.inventory);
    const total = ACH.reduce((x, ac) => x + ac.tiers.length, 0), got = ACH.reduce((x, ac) => x + achTier(ac, st, owned), 0);
    $('pf-achcount').textContent = t('screens.profile.stages', { got, total });
    // Freeze the opening order through claims and refreshes. The first known server reply finalizes an online opening.
    if (!achievementOrder || (!orderReady && tiers !== null)) {
      const recent = statsFrom === 'pause' ? ctx.recentUnlocks?.ids(profile.id) ?? [] : [];
      achievementOrder = recentFirst(ACH, recent, st, owned, tiers === null ? null : tiers?.tiers);
      orderReady = tiers !== null;
    }
    const shown = filterAchievements(achievementOrder, achFilter, st, owned);
    // Claims pay from stored stats; the pause list shows a running preview, so it never offers one.
    const rowOpts = { gold: ctx.query.features.progression, claim: statsFrom !== 'pause' && !!ctx.profileActions, offline: ctx.cloud?.economy?.mode?.(s.profile!.id) === 'offline' };
    const focused = focusedClaim();   // the new markup replaces every claim button: the focus stays on the same achievement
    $('pf-ach').innerHTML = shown.map(ac => {
      const reward = tiers === undefined ? {} : { rewardTier: tiers === null ? null : tiers.tiers[ac.id] ?? 0, payableTier: tiers === null ? null : tiers.payableTiers[ac.id] ?? 0, keptTier: tiers?.kept?.[ac.id] };
      return achievementRow(ac, st, owned, { ...rowOpts, ...reward });
    }).join('');
    if (focused) claims().find(b => b.dataset.claim === focused)?.focus();
    $('pf-achempty').hidden = shown.length > 0;
    renderFilter();
    renderTitle();
  }
  function setTab(next: StatsTab): void {
    next = statsTabFor(statsFrom, next);
    if (next === 'ach' && !ctx.query.features.achievements) next = 'stats';   // Purist mode: no achievements tab
    const changed = tab !== next;
    tab = next;
    // The row keeps its buttons on a tab switch, so the delayed Enter refocus leaves the focused tab alone.
    renderTabs();
    el.querySelectorAll<HTMLElement>('[data-sec]').forEach(sec => { sec.hidden = sec.dataset.sec !== tab; });
    renderTitle();
    if (changed) handle.onTabChange?.(tab);
  }
  function show(from: StatsFrom, next: StatsTab): void {
    statsFrom = from; achFilter = 'all'; achievementOrder = null; orderReady = false;
    // Every opening shows waiting rows until a fresh reply lands.
    if (s.profile) ctx.achievementRewards?.load(s.profile.id, 'reset');
    ctx.router.show(STATS_DEF.id); render(); setTab(next);
  }
  filterSel.addEventListener('change', () => { achFilter = filterSel.value as AchFilter; render(); });
  /** One delegated handler for every claim button. The pressed button leaves with the re-render, so a focused one hands focus to the claim button now in its place, else the one before it, else the filter. A player who moved the focus meanwhile keeps it. */
  $('pf-ach').addEventListener('click', e => {
    const btn = closestTarget<HTMLButtonElement>(e, 'button[data-claim]'), id = btn?.dataset.claim;
    if (!btn || !id || statsFrom === 'pause' || !ctx.profileActions) return;
    const at = claims().indexOf(btn), hadFocus = document.activeElement === btn;
    const done = (): void => {
      // A repaint before the answer replaces the pressed button: the focus is on its new copy, or on the body when that claim is gone.
      const focused = document.activeElement, untouched = focused === btn || focusedClaim() === id || (!btn.isConnected && focused === document.body);
      render();
      if (hadFocus && untouched) { const left = claims(); (left[at] ?? left[at - 1] ?? filterSel).focus(); }
    };
    // A live profile claims through the server: the answer comes later (#1346); a local claim answers at once.
    const tiers = rewardTiers();
    const paid = ctx.profileActions.claimAchievement(id, tiers === undefined ? undefined : tiers?.tiers[id] ?? 0);
    if (typeof paid === 'number') done(); else void paid.then(done);
  });
  $('pf-stats').addEventListener('click', e => {
    if (!closestTarget(e, '#st-play')) return;
    statsFrom = 'menu';
    ctx.home.to('m-sub');
  });
  $('st-back').addEventListener('click', () => {
    const from = statsFrom;
    statsFrom = 'menu';
    back(from);
  });
  applyI18n(el);
  const handle: StatsHandle = { el, def: STATS_DEF, render, show, setTab, tab: () => tab, from: () => statsFrom,
    leave: () => { statsFrom = 'menu'; ctx.home.title(); } };
  return handle;
}
