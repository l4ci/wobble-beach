import type { SessionQuery, SessionView, UiContext } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { ACH, fmtTime } from '../../data/achievements';
import { wardrobeOwned } from '../../data/items';
import { achTier, recentFirst } from '../../profile/achievements';
import type { RecentUnlocks } from '../../profile/recent-unlocks';
import { $, esc } from '../dom';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { tabRow } from '../components/tab-row';
import { t } from '../../i18n';
import type { TextKey } from '../../i18n';

const HTML = `<div id="m-stats" class="cv" hidden>
      <div id="st-tabs"></div>
      <div class="sect" data-sec="stats" id="st-pane-stats">
        <div id="pf-stats" class="statgrid"></div>
      </div>
      <div class="sect" data-sec="ach" id="st-pane-ach" hidden>
        <div class="label"><span data-i18n="screens.profile.tabAch"></span> <span id="pf-achcount" style="opacity:.6;font-size:16px;-webkit-text-stroke:0;color:#6b7390;font-family:Fredoka"></span></div>
        <div id="pf-ach" class="achgrid"></div>
      </div>
      <div class="actions">
        <button id="st-back" class="primary" data-i18n="screens.common.close"></button>
      </div>
    </div>`;

export const STATS_DEF: ScreenDef = { id: 'm-stats', group: 'menu', primary: 'st-back' };

export type StatsTab = 'stats' | 'ach';
export type StatsFrom = 'menu' | 'profile' | 'pause';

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
  router: Pick<ScreenRouter, 'show'>;
  query: Pick<SessionQuery, 'features'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
  /** Achievements reached this page session; absent means the fixed order. */
  recentUnlocks?: Pick<RecentUnlocks, 'ids'>;
  /** Stored stats plus the running game; read only when opened from the pause list. */
  statsPreview?: UiContext['statsPreview'];
}

/** Statistik und Erfolge des aktiven Profils als eigene Ansicht: gelber Titel statt Kopfzeile, Rückkehr zum Öffner. */
export function mountStats(root: HTMLElement, ctx: StatsPorts, back: (from: StatsFrom) => void): StatsHandle {
  const el = insertCard(root, STATS_DEF.id, HTML);
  const s = ctx.session;
  let tab: StatsTab = 'stats', statsFrom: StatsFrom = 'menu';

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
  function render(): void {
    const profile = s.profile;
    if (!profile) return;
    const st = (statsFrom === 'pause' ? ctx.statsPreview?.running(profile.id) : null) ?? s.stats[profile.id];
    const q = st.games ? Math.round(100 * st.wins / st.games) : 0;
    const cell = (v: string | number, k: TextKey) => `<div class="stat"><b>${esc(v)}</b><span>${t(k)}</span></div>`;
    $('pf-stats').innerHTML = cell(st.games, 'screens.stat.games') + cell(st.wins, 'screens.stat.wins') + cell(st.losses, 'screens.stat.losses') + cell(q + ' %', 'screens.stat.winRate') +
      cell(`${st.points} : ${st.pointsAgainst}`, 'screens.stat.points') + cell(st.touches, 'screens.stat.touches') + cell(st.smashes, 'screens.stat.smashes') + cell(st.faults, 'screens.stat.faults') +
      cell(st.longestRally, 'screens.stat.rally') + cell(st.bestStreak, 'screens.stat.streak') + cell(`${st.botWins[0]}·${st.botWins[1]}·${st.botWins[2]}`, 'screens.stat.botWins') +
      cell(`${st.tournamentWins}/${st.tournaments}`, 'screens.stat.tournaments') + cell(fmtTime(st.seconds), 'screens.stat.time') +
      (ctx.query.features.progression ? cell(st.gold, 'screens.stat.gold') : '');
    renderTabs();
    const owned = wardrobeOwned(profile.inventory);
    const total = ACH.reduce((x, ac) => x + ac.tiers.length, 0), got = ACH.reduce((x, ac) => x + achTier(ac, st, owned), 0);
    $('pf-achcount').textContent = t('screens.profile.stages', { got, total });
    // Only the pause origin moves recent unlocks up; menu and profile keep the catalogue order.
    const ordered = statsFrom === 'pause' && ctx.recentUnlocks ? recentFirst(ACH, ctx.recentUnlocks.ids(profile.id), st, owned) : ACH;
    $('pf-ach').innerHTML = ordered.map(ac => {
      const tier = achTier(ac, st, owned), v = ac.val(st, owned), maxed = tier >= ac.tiers.length;
      const nextN = maxed ? ac.tiers[ac.tiers.length - 1][0] : ac.tiers[tier][0], prevN = tier > 0 ? ac.tiers[tier - 1][0] : 0;
      const pct = maxed ? 100 : Math.min(100, Math.round(100 * (v - prevN) / (nextN - prevN)));
      const f = ac.fmt || ((x: number) => x);
      const title = tier > 0 ? ac.tiers[tier - 1][1] : ac.tiers[0][1];
      const sub = maxed ? t('screens.ach.maxed', { value: f(v) }) : `${f(v)} / ${f(nextN)} → ${ac.tiers[tier][1]}`;
      const stars = ac.tiers.map((_, k) => k < tier ? '★' : '☆').join('');
      if (ac.hidden && tier === 0) return `<div class="ach locked"><span class="ic">❓</span><div style="flex:1"><b>${t('screens.ach.hiddenTitle')}</b><small>${t('screens.ach.hiddenSub')}</small></div></div>`;
      return `<div class="ach ${tier > 0 ? '' : 'locked'}"><span class="ic">${ac.ic}</span><div style="flex:1"><b>${title} <span style="opacity:.6;font-weight:400;font-size:11px">${stars}</span></b><small>${ac.name} · ${sub}</small><div class="bar"><i style="width:${pct}%"></i></div></div></div>`;
    }).join('');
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
    statsFrom = from;
    ctx.router.show(STATS_DEF.id); render(); setTab(next);
  }
  $('st-back').addEventListener('click', () => {
    const from = statsFrom;
    statsFrom = 'menu';
    if (from !== 'profile') $('m-title').textContent = 'Wobble Beach';
    back(from);
  });
  applyI18n(el);
  const handle: StatsHandle = { el, def: STATS_DEF, render, show, setTab, tab: () => tab, from: () => statsFrom,
    leave: () => { statsFrom = 'menu'; $('m-title').textContent = 'Wobble Beach'; } };
  return handle;
}
