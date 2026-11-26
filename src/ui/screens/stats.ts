import type { ProfileActions, SessionQuery, SessionView, UiContext } from '../context';
import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import type { ScreenDef, ScreenRouter } from '../router';
import { ACH, ownedCounts } from '../../data/achievements';
import { achTier, filterAchievements, recentFirst, type AchFilter } from '../../profile/achievements';
import type { RecentUnlocks } from '../../profile/recent-unlocks';
import { $, closestTarget } from '../dom';
import { closeButton } from '../components/close-button';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import type { EconomyPorts } from '../contracts/economy';
import { achievementRow } from '../components/achievement-row';
import { tabRow } from '../components/tab-row';
import { t } from '../../i18n';
import { statGroupsHtml } from '../components/stat-groups';

const HTML = `<div id="m-stats" class="cv" hidden>
      <div id="st-tabs"></div>
      <div class="sect" data-sec="stats" id="st-pane-stats">
        <div id="pf-stats" class="sgs"></div>
      </div>
      <div class="sect" data-sec="ach" id="st-pane-ach" hidden>
        <div class="ach-head"><select id="pf-achfilter" data-i18n-aria-label="screens.ach.filterLabel"></select><span id="pf-achcount"></span></div>
        <div id="pf-ach" class="achlist"></div>
        <p id="pf-achempty" class="ach-empty" data-i18n="screens.ach.filterEmpty" hidden></p>
      </div>
      ${closeButton('st-back', 'screens.common.close')}
    </div>`;

export const STATS_DEF: ScreenDef = { id: 'm-stats', group: 'menu', primary: 'st-back' };

export type StatsTab = 'stats' | 'ach';
/** Options of the achievements filter with their labels, All first (the default on every opening). */
const ACH_FILTERS = [['all', 'screens.ach.filterAll'], ['done', 'screens.ach.filterDone'], ['progress', 'screens.ach.filterProgress'], ['locked', 'screens.ach.filterLocked']] as const satisfies readonly (readonly [AchFilter, string])[];
export type StatsFrom = 'menu' | 'pause';

export interface StatsHandle extends ScreenHandle {
  show(from: StatsFrom, tab: StatsTab): void;
  setTab(tab: StatsTab): void;
  tab(): StatsTab;
  /** Who opened the screen; "Schließen" returns there. */
  from(): StatsFrom;
  onTabChange?: (tab: StatsTab) => void;
  /** Close cleanup when a route leaves the screen without its button. */
  leave(): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface StatsPorts {
  achievementRewards?: UiContext['achievementRewards'];
  /** The server's economy (#1346): offline, the claim buttons are disabled. */
  economy?: Pick<EconomyPorts, 'mode'>;
  router: Pick<ScreenRouter, 'show'>;
  query: Pick<SessionQuery, 'features'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
  /** Achievements reached this page session; absent means the fixed order. */
  recentUnlocks?: Pick<RecentUnlocks, 'ids'>;
  /** Stored stats plus the running game; read only when opened from the pause list. */
  statsPreview?: UiContext['statsPreview'];
  /** Pays an achievement's open tiers (#1406); absent means rows show no claim button. */
  profileActions?: Pick<ProfileActions, 'claimAchievement'>;
}

/** Statistik und Erfolge des aktiven Profils als eigene Ansicht: gelber Titel statt Kopfzeile, Rückkehr zum Öffner. */
export function mountStats(root: HTMLElement, ctx: StatsPorts, back: (from: StatsFrom) => void): StatsHandle {
  const el = insertCard(root, STATS_DEF.id, HTML);
  const s = ctx.session;
  let tab: StatsTab = 'stats', statsFrom: StatsFrom = 'menu', achFilter: AchFilter = 'all';
  let rewardTiers: AchievementRewardTiers | null = null, rewardRead = 0, rewardScope = '';
  const serverRewards = (): boolean => !!ctx.achievementRewards && (ctx.economy?.mode?.(s.profile?.id ?? '') ?? 'local') !== 'local';
  const scope = (): string => `${ctx.achievementRewards?.scope?.() ?? ''}/${s.profile?.id ?? ''}`;
  async function readRewards(): Promise<void> {
    const profileId = s.profile?.id, seq = ++rewardRead, readingScope = scope();
    if (!profileId || !serverRewards()) return;
    const tiers = await ctx.achievementRewards!.read(profileId);
    if (seq !== rewardRead || scope() !== readingScope) return;
    rewardTiers = tiers; render();
  }
  const filterSel = $<HTMLSelectElement>('pf-achfilter');

  function renderTitle(): void {
    if (!el.hidden) $('m-title').textContent = t(tab === 'stats' ? 'screens.title.stats' : 'screens.title.achievements');
  }
  /** The Erfolge tab exists only with achievements (not in purist mode). */
  function renderTabs(): void {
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
  function render(): void {
    const profile = s.profile;
    if (!profile) return;
    if (rewardScope !== scope()) {
      rewardScope = scope(); rewardTiers = null;
      if (!el.hidden) void readRewards();
    }
    const st = (statsFrom === 'pause' ? ctx.statsPreview?.running(profile.id) : null) ?? s.stats[profile.id];
    $('pf-stats').innerHTML = statGroupsHtml(st, { gold: ctx.query.features.progression });
    renderTabs();
    const owned = ownedCounts(profile.inventory);
    const total = ACH.reduce((x, ac) => x + ac.tiers.length, 0), got = ACH.reduce((x, ac) => x + achTier(ac, st, owned), 0);
    $('pf-achcount').textContent = t('screens.profile.stages', { got, total });
    // Only the pause origin moves recent unlocks up; menu and profile keep the catalogue order.
    const ordered = statsFrom === 'pause' && ctx.recentUnlocks ? recentFirst(ACH, ctx.recentUnlocks.ids(profile.id), st, owned) : ACH;
    const shown = filterAchievements(ordered, achFilter, st, owned);
    // Claims pay from stored stats; the pause list shows a running preview, so it never offers one.
    const rowOpts = { gold: ctx.query.features.progression, claim: statsFrom !== 'pause' && !!ctx.profileActions, offline: ctx.economy?.mode?.(s.profile!.id) === 'offline' };
    $('pf-ach').innerHTML = shown.map(ac => {
      const reward = serverRewards() ? { rewardTier: rewardTiers === null ? null : rewardTiers.tiers[ac.id] ?? 0, payableTier: rewardTiers === null ? null : rewardTiers.payableTiers[ac.id] ?? 0 } : {};
      return achievementRow(ac, st, owned, { ...rowOpts, ...reward });
    }).join('');
    $('pf-achempty').hidden = shown.length > 0;
    renderFilter();
    renderTitle();
  }
  function setTab(next: StatsTab): void {
    if (next === 'ach' && !ctx.query.features.achievements) next = 'stats';   // Puristen-Modus: kein Erfolge-Tab
    const changed = tab !== next;
    tab = next;
    // The row keeps its buttons on a tab switch, so the delayed Enter refocus leaves the focused tab alone.
    renderTabs();
    el.querySelectorAll<HTMLElement>('[data-sec]').forEach(sec => { sec.hidden = sec.dataset.sec !== tab; });
    renderTitle();
    if (changed) handle.onTabChange?.(tab);
  }
  function show(from: StatsFrom, next: StatsTab): void {
    statsFrom = from; achFilter = 'all'; rewardTiers = null; rewardScope = scope();
    ctx.router.show(STATS_DEF.id); render(); setTab(next); void readRewards();
  }
  filterSel.addEventListener('change', () => { achFilter = filterSel.value as AchFilter; render(); });
  /** One delegated handler for every claim button. The pressed button leaves with the re-render, so a focused one hands focus to the claim button now in its place, else the one before it, else the filter. */
  $('pf-ach').addEventListener('click', e => {
    const btn = closestTarget<HTMLButtonElement>(e, 'button[data-claim]'), id = btn?.dataset.claim;
    if (!btn || !id || statsFrom === 'pause' || !ctx.profileActions) return;
    const claims = () => [...$('pf-ach').querySelectorAll<HTMLButtonElement>('button[data-claim]')];
    const at = claims().indexOf(btn), hadFocus = document.activeElement === btn;
    const done = (): void => {
      render();
      if (hadFocus) { const left = claims(); (left[at] ?? left[at - 1] ?? filterSel).focus(); }
    };
    // A live profile claims through the server: the answer comes later (#1346); a local claim answers at once.
    const paid = ctx.profileActions.claimAchievement(id, serverRewards() ? rewardTiers?.tiers[id] ?? 0 : undefined);
    if (typeof paid === 'number') done(); else void paid.then(done);
  });
  $('st-back').addEventListener('click', () => {
    const from = statsFrom;
    statsFrom = 'menu';
    $('m-title').textContent = 'Wobble Beach';
    back(from);
  });
  applyI18n(el);
  const handle: StatsHandle = { el, def: STATS_DEF, render, show, setTab, tab: () => tab, from: () => statsFrom,
    leave: () => { rewardRead++; rewardTiers = null; statsFrom = 'menu'; $('m-title').textContent = 'Wobble Beach'; } };
  return handle;
}
