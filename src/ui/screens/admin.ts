import { VISIT_MODES, type AdminAccounts, type AdminGrowthDay, type AdminStats, type AdminVisitDay, type VisitMode } from '@wobble/shared';
import { isPublicId } from '@wobble/shared/protocol';
import type { AdminFeedbackTab, AdminUi, RatingWeeks } from '../contracts/admin';
import type { PlaytestPorts } from '../contracts/playtest';
import type { ScreenRouter } from '../router';
import { tabRow } from '../components/tab-row';
import { closeButton } from '../components/close-button';
import { adminTile } from '../components/admin-tile';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { $, esc } from '../dom';
import { CHART_STYLES, mountLineChart, type ChartStyle, type LineChartSpec, type LineSeries } from '../components/line-chart';
import { mountPieChart, type PieChartSpec } from '../components/pie-chart';
import { applyI18n } from '../i18n-dom';
import { getLang, t, type TextKey } from '../../i18n';
import { ADMIN_FIELDS, adminFieldKey, visitModeKey, type AdminGroup } from '../text-keys';
import { ADMIN_DEF } from './defs';
import { adminBotsChart, adminBotsFigures, type BotLevelFilter } from './admin-bots';
import { ADMIN_CONNECTIONS_HTML, mountAdminConnections } from './admin-connections';
import { ADMIN_PLAYTEST_HTML, mountAdminPlaytest } from './admin-playtest';

const HTML = `<div id="m-admin" class="cv" hidden>
  <p id="admin-status" role="status" aria-live="polite"></p>
  <div class="admin-statusline"><p id="admin-asof"></p><button id="admin-refresh" class="btn" data-i18n="admin.refresh"></button></div>
  <div id="admin-tabs"></div>
  <div id="admin-panel" role="tabpanel" aria-labelledby="admin-tab-home">
  <div id="admin-periods" class="admin-periods" hidden><button id="admin-period-7" class="chip" aria-pressed="true"></button><button id="admin-period-30" class="chip" aria-pressed="false"></button></div>
  <div id="admin-figures"></div>
  <section id="admin-accounts" class="sect" hidden>
    <h3 data-i18n="admin.accountList.title"></h3>
    <p data-i18n="admin.accountList.hint"></p>
    <p id="admin-accounts-status" role="status" aria-live="polite"></p>
    <p id="admin-accounts-asof"></p>
    <div id="admin-account-list"></div>
    <button id="admin-accounts-next" class="btn" data-i18n="admin.accountList.next" hidden></button>
  </section>
  ${ADMIN_CONNECTIONS_HTML}
  ${ADMIN_PLAYTEST_HTML}
  <section id="admin-feedback" class="sect" hidden></section>
  <button id="admin-go-statistics" class="btn" data-i18n="admin.home.statistics"></button>
  </div>
  ${closeButton('admin-back', 'screens.common.close')}
</div>`;
export { ADMIN_DEF } from './defs';

type AdminTab = 'home' | 'statistics' | 'accounts' | 'connections' | 'playtest' | 'feedback' | 'system';
const TABS: readonly AdminTab[] = ['home', 'statistics', 'accounts', 'connections', 'playtest', 'feedback', 'system'];

const number = (value: number) => value.toLocaleString(getLang());
function readableBytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return t('admin.unavailable');
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB', 'ZiB', 'YiB'];
  let size = value, unit = 0;
  // Promote a unit when the displayed (rounded) number would reach 1024.
  while (unit < units.length - 1 && Math.round(size * (unit ? 10 : 1)) / (unit ? 10 : 1) >= 1024) { size /= 1024; unit++; }
  return `${size.toLocaleString(getLang(), { maximumFractionDigits: unit ? 1 : 0 })} ${units[unit]}`;
}

/** Screen-local chart choices: extra match-mode lines, room table, and bot difficulty. */
export interface AdminChartView { modes?: ReadonlySet<VisitMode>; roomsTable?: boolean; botLevel?: BotLevelFilter }
type ChartSpec = { kind: 'line'; spec: LineChartSpec } | { kind: 'pie'; spec: PieChartSpec };

/** One mode, one look: the same colour in the matches line chart and the match-types pie. */
const MODE_STYLES: Record<VisitMode, ChartStyle> = { solo: CHART_STYLES.green, '2p': CHART_STYLES.purple, bots: CHART_STYLES.amber, tournament: CHART_STYLES.pink, online: CHART_STYLES.sky };
const isDay = (d: unknown): d is { day: string } => !!d && typeof (d as { day?: unknown }).day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test((d as { day: string }).day);
/** The rows of an optional per-day series, or null when the server sent none or a malformed one (shown as Unavailable). */
function dayRows<T extends { day: string }>(days: unknown): T[] | null {
  return Array.isArray(days) && days.every(isDay) ? [...(days as T[])].sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0) : null;
}
const count = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

type Row<T> = T | null;
interface SeriesOf<T> extends Omit<LineSeries, 'values'> { pick(row: T): unknown }
/** A line chart over `rows` (oldest first; a null row has no data); null rows: the server sent no series. */
function lineOf<T extends { day: string }>(id: string, title: string, days: readonly string[], rows: readonly Row<T>[] | null, list: SeriesOf<T>[]): ChartSpec {
  return { kind: 'line', spec: { id, title, days: rows ? days : [], series: rows && list.map(({ pick, ...s }) => ({ ...s, values: rows.map(r => r ? count(pick(r)) : null) })) } };
}
const matchTotal = (r: AdminVisitDay): number | null =>
  VISIT_MODES.reduce<number | null>((sum, m) => { const v = count(r.matches?.[m]); return sum === null || v === null ? null : sum + v; }, 0);

/** Every chart of a tab, built from the aggregates; missing data gives a null series (Unavailable), never zeros. */
export function adminCharts(stats: AdminStats, tab: AdminTab, period: 7 | 30 = 7, view: AdminChartView = {}): ChartSpec[] {
  if (tab === 'statistics') {
    const bots = adminBotsChart(stats, period, view.botLevel);
    const botCharts: ChartSpec[] = bots ? [{ kind: 'line', spec: bots }] : [];
    const tracking = stats.tracking;
    if (!tracking || tracking.coverage !== 'recorded') return botCharts;
    const all = dayRows<AdminVisitDay>(tracking.daily?.days)?.slice(-period) ?? null, since = tracking.daily?.since;
    const days = all?.map(r => r.day) ?? [];
    // Rows before the first recorded day are zero only because nothing was recorded: no data, not a count.
    const rows = all && all.map(r => typeof since === 'string' && r.day >= since ? r : null);
    const modes = view.modes ?? new Set<VisitMode>(), p = tracking.periods.find(x => x.days === period);
    return [
      ...botCharts,
      lineOf('admin-chart-visits', t('admin.chart.visits'), days, rows, [
        { id: 'visits', label: t('admin.tracking.visits'), style: CHART_STYLES.blue, pick: r => r.visits },
        { id: 'direct', label: t('admin.tracking.direct'), style: CHART_STYLES.orange, pick: r => r.directVisits }]),
      lineOf('admin-chart-matches', t('admin.chart.matches'), days, rows, [
        { id: 'total', label: t('admin.chart.allMatches'), style: CHART_STYLES.ink, pick: matchTotal },
        ...VISIT_MODES.map((m): SeriesOf<AdminVisitDay> => ({ id: m, label: t(visitModeKey(m)), style: MODE_STYLES[m], toggle: true, hidden: !modes.has(m), pick: r => r.matches?.[m] }))]),
      lineOf('admin-chart-registrations', t('admin.chart.registrations'), days, rows, [
        { id: 'registrations', label: t('admin.tracking.registrations'), style: CHART_STYLES.blue, pick: r => r.registrations }]),
      { kind: 'pie', spec: { id: 'admin-chart-match-types', title: t('admin.chart.matchTypes'), slices: p ? VISIT_MODES.map(m => ({ id: m, label: t(visitModeKey(m)), value: p.matches?.[m] ?? NaN, color: MODE_STYLES[m].color })) : null } },
      { kind: 'pie', spec: { id: 'admin-chart-visit-types', title: t('admin.chart.visitTypes'), slices: p ? [
        { id: 'direct', label: t('admin.tracking.direct'), value: p.directVisits, color: CHART_STYLES.blue.color },
        // A malformed or inconsistent period (more direct visits than visits) gives NaN or a negative share: Unavailable, not 0.
        { id: 'referred', label: t('admin.chart.referred'), value: (count(p.visits) ?? NaN) - (count(p.directVisits) ?? NaN), color: 'var(--sun)' }] : null } },
    ];
  }
  if (tab === 'accounts') {
    const rows = dayRows<AdminGrowthDay>(stats.growth?.days);
    return [lineOf('admin-chart-growth', t('admin.chart.growth'), rows?.map(r => r.day) ?? [], rows, [
      { id: 'accounts', label: t('admin.chart.newAccounts'), style: CHART_STYLES.blue, pick: r => r.accounts },
      { id: 'guests', label: t('admin.chart.newGuests'), style: CHART_STYLES.orange, pick: r => r.guestDevices }])];
  }
  if (tab === 'system' && stats.rooms && !view.roomsTable) {
    type RoomDay = NonNullable<AdminStats['rooms']>['days'][number];
    const rows = stats.rooms.coverage === 'unavailable' ? null : dayRows<RoomDay>(stats.rooms.days);
    return [lineOf('admin-chart-rooms', t('admin.rooms.created'), rows?.map(r => r.day) ?? [], rows, [
      { id: 'code', label: t('admin.rooms.code'), style: CHART_STYLES.blue, pick: r => r.code },
      { id: 'quick', label: t('admin.rooms.quick'), style: CHART_STYLES.orange, pick: r => r.quick }])];
  }
  return [];
}
/** An empty chart host: `mountCharts` paints it once, at its measured width (#1660). */
const chartHost = (c: ChartSpec) => `<div class="chart" id="${esc(c.spec.id)}" data-chart-kind="${c.kind}"></div>`;
const chartCard = (c: ChartSpec, meta = '') => `<figure class="admin-chart" data-chart-card="${esc(c.spec.id)}"><figcaption>${esc(c.spec.title)}</figcaption>${meta ? `<p>${esc(meta)}</p>` : ''}${chartHost(c)}</figure>`;
const chartsOf = (specs: ChartSpec[], id: string) => specs.find(c => c.spec.id === id);

/** Only known aggregate keys enter the screen; zeros and unknowns stay distinct. */
export function adminFigures(stats: AdminStats, tab: AdminTab = 'home', period: 7 | 30 = 7, view: AdminChartView = {}): string {
  if (tab === 'connections' || tab === 'playtest' || tab === 'feedback') return '';   // their own data, not the statistics (admin-connections.ts, admin-playtest.ts, admin-feedback.ts)
  const charts = adminCharts(stats, tab, period, view);
  function group(name: AdminGroup, hint?: TextKey): string {
    const values: Record<string, number | null> = stats[name];
    const rows = ADMIN_FIELDS[name].map((field: string) => {
      const value = values[field], bytes = field.endsWith('Bytes');
      return adminTile(t(adminFieldKey(name, field)), value === null ? t('admin.unavailable') : bytes ? readableBytes(value) : number(value), '',
        bytes && value !== null && Number.isFinite(value) && value >= 0 ? t('admin.bytes', { value: number(value) }) : '');
    }).join('');
    return `<section class="sect" data-admin-group="${name}"><h3>${esc(t(`admin.${name}`))}</h3><dl class="admin-tiles">${rows}</dl>${hint ? `<p>${esc(t(hint))}</p>` : ''}</section>`;
  }
  if (tab === 'home') {
    const tracking = stats.tracking;
    return `<dl class="admin-home">${adminTile(t('admin.tracking.visitors'), tracking?.coverage === 'recorded' ? number(tracking.live.visitors) : t('admin.unavailable'), 'data-live-visitors')}</dl>`;
  }
  if (tab === 'statistics') return trackingFigures(stats.tracking, period, charts) + adminBotsFigures(stats, period, view.botLevel);
  if (tab === 'accounts') return group('accounts', 'admin.accountHint') + group('devices', 'admin.deviceHint') + charts.map(c => chartCard(c, t('admin.chart.days'))).join('');
  return group('storage') + roomFigures(stats.rooms, charts, !!view.roomsTable);
}

function trackingFigures(tracking: AdminStats['tracking'], period: 7 | 30, charts: ChartSpec[]): string {
  const title = `<h3>${esc(t('admin.tracking.title'))}</h3>`;
  if (!tracking || tracking.coverage === 'unavailable') return `<section id="admin-tracking" class="sect">${title}<p>${esc(t('admin.unavailable'))}</p></section>`;
  const tile = (label: string, value: number, marker = '') => adminTile(label, number(value), marker);
  const modes = (values: Record<VisitMode, number>) => VISIT_MODES.map(mode => tile(t(visitModeKey(mode)), values[mode])).join('');
  const p = tracking.periods.find(p => p.days === period);
  const figures = p ? `<section data-period="${p.days}">
    <h4>${esc(t('admin.tracking.period', { days: p.days }))}</h4>
    <dl class="admin-tiles">${tile(t('admin.tracking.visits'), p.visits, 'data-visits')}${tile(t('admin.tracking.direct'), p.directVisits)}${tile(t('admin.tracking.registrations'), p.registrations)}</dl>
    <div class="admin-charts">${['admin-chart-visits', 'admin-chart-matches', 'admin-chart-registrations', 'admin-chart-match-types', 'admin-chart-visit-types'].map(id => chartsOf(charts, id)).filter(c => !!c).map(c => chartCard(c, c.spec.id === 'admin-chart-matches' ? t('admin.chart.modesHint') : '')).join('')}</div>
    <p>${esc(t('admin.chart.days'))}</p>
    <h4>${esc(t('admin.tracking.matches'))}</h4><dl class="admin-tiles">${modes(p.matches)}</dl>
    <h4>${esc(t('admin.tracking.referrers'))}</h4>${p.referrers.length ? `<dl class="admin-referrers">${p.referrers.map(r => `<div><dt>${esc(r.host)}</dt><dd>${esc(number(r.visits))}</dd></div>`).join('')}</dl>` : `<p>${esc(t('admin.tracking.none'))}</p>`}
  </section>` : `<p>${esc(t('admin.unavailable'))}</p>`;
  return `<section id="admin-tracking" class="sect">${title}
    <h4>${esc(t('admin.tracking.live'))}</h4>
    <dl class="admin-tiles">${tile(t('admin.tracking.visitors'), tracking.live.visitors, 'data-live-visitors')}${tile(t('admin.tracking.activeMatches'), tracking.live.matches.total, 'data-live-matches')}</dl>
    <dl class="admin-tiles admin-modes">${modes(tracking.live.matches)}</dl>
    <p>${esc(t('admin.tracking.liveHint', { seconds: tracking.live.windowSeconds }))}</p>
    ${figures}<p>${esc(t('admin.tracking.hint'))}</p>
  </section>`;
}

function roomFigures(rooms: AdminStats['rooms'], charts: ChartSpec[], asTable: boolean): string {
  if (!rooms) return `<section class="sect"><h3>${esc(t('admin.rooms'))}</h3><p>${esc(t('admin.unavailable'))}</p></section>`;
  const cell = (value: number | null) => value === null ? '—' : value.toLocaleString(getLang());
  const rows = rooms.days.map(day => `<tr><th scope="row">${esc(day.day)}</th><td>${esc(cell(day.code))}</td><td>${esc(cell(day.quick))}</td><td>${esc(t(`admin.rooms.day.${day.coverage}`))}</td></tr>`).join('');
  return `<section class="sect"><h3>${esc(t('admin.rooms'))}</h3>
    <dl class="admin-tiles">${adminTile(t('admin.rooms.current'), number(rooms.current))}</dl>
    <p>${esc(t('admin.rooms.hint'))}</p>
    <h4>${esc(t('admin.rooms.created'))}</h4>
    <p>${esc(rooms.since ? t('admin.rooms.since', { time: new Date(rooms.since).toLocaleString(getLang(), { timeZoneName: 'short' }) }) : t('admin.rooms.noSince'))}</p>
    <p>${esc(t(`admin.rooms.coverage.${rooms.coverage}`))}</p>
    <button id="admin-rooms-switch" class="btn" type="button">${esc(t(asTable ? 'admin.chart.showChart' : 'admin.chart.showTable'))}</button>
    ${asTable ? `<table class="admin-rooms-table">
      <caption>${esc(t('admin.rooms.caption'))}</caption>
      <thead><tr><th scope="col">${esc(t('admin.rooms.day'))}</th><th scope="col">${esc(t('admin.rooms.code'))}</th><th scope="col">${esc(t('admin.rooms.quick'))}</th><th scope="col">${esc(t('admin.rooms.status'))}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>` : charts.map(c => chartCard(c)).join('')}
  </section>`;
}

/** The scale is always 0 to 5, so that weeks compare. */
export const ratingChart = ({ title, days, ...line }: RatingWeeks): LineChartSpec => ({ id: 'admin-feedback-weeks', title, days, top: 5, series: [{ id: 'average', style: CHART_STYLES.blue, ...line }] });

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface AdminPorts {
  router: Pick<ScreenRouter, 'show'>;
  cloud?: { admin: AdminUi } | null;
  playtest?: Pick<PlaytestPorts, 'trial'>;
}

/** No link for a hidden entry; absent fields keep the older UUID/time row. */
function accountName(a: AdminAccounts['accounts'][number]): string {
  if (a.name === undefined) return '';
  const name = a.hidden === false && isPublicId(a.publicId)
    ? `<a href="#/p/${a.publicId}">${esc(a.name)}</a>` : esc(a.name);
  return `<dd data-account-name>${name}${a.hidden ? ` <small data-account-hidden>(${esc(t('admin.accountList.hidden'))})</small>` : ''}</dd>`;
}

export function mountAdmin(root: HTMLElement, ctx: AdminPorts, back: () => void): ScreenHandle & { show(): void; /** A trial match (#3065) was left: back to the numbers, on the tab the admin came from. */ trialLeft(): void } {
  const el = insertCard(root, ADMIN_DEF.id, HTML);
  const connections = mountAdminConnections(() => ctx.cloud?.admin);
  const playtest = mountAdminPlaytest(() => ctx.cloud?.admin, () => ctx.playtest?.trial);
  let feedback: AdminFeedbackTab | null = null, feedbackLoading = false;
  /** The Feedback tab (#3096) is a part of its own: its code comes at the first look, and again at the next one or on Refresh when that failed. */
  function openFeedback(): void {
    const admin = ctx.cloud?.admin;
    if (feedback) { feedback.open(); return; }
    if (feedbackLoading || !admin?.view.allowed) return;
    const section = $('admin-feedback'), say = (key: TextKey) => { section.innerHTML = `<p role="status">${esc(t(key))}</p>`; };
    feedbackLoading = true; say('admin.feedback.loading');
    void admin.feedback().then(code => {
      section.innerHTML = code.html; applyI18n(section);
      feedback = code.mount({ tile: adminTile, chart: (host, weeks) => { mountLineChart(host, ratingChart(weeks)); } });
      render(); if (tab === 'feedback') feedback.open();
    }).catch(() => { say('admin.feedback.error'); }).finally(() => { feedbackLoading = false; });
  }
  let tab: AdminTab = 'home', period: 7 | 30 = 7, accountsLoaded = false, roomsTable = false;
  const modes = new Set<VisitMode>();
  let botLevel: BotLevelFilter = 'all';
  function selectTab(id: string): void {
    tab = id as AdminTab;
    render();
    if (tab === 'connections') connections.open();
    if (tab === 'playtest') playtest.open();
    if (tab === 'feedback') openFeedback();
    if (tab === 'accounts' && !accountsLoaded && ctx.cloud?.admin.view.allowed) {
      accountsLoaded = true;
      void ctx.cloud?.admin.loadAccounts();
    }
  }
  function render(): void {
    applyI18n(el);
    if (!el.hidden) setCardTitle(t('admin.title'));
    const view = ctx.cloud?.admin.view, allowed = !!view?.allowed;
    if (!allowed) accountsLoaded = false;
    const stats = allowed ? view.stats : null;
    tabRow($('admin-tabs'), TABS.map(id => ({ id, label: t(`admin.tab.${id}`), elId: `admin-tab-${id}`, controls: 'admin-panel' })), tab, selectTab);
    $('admin-panel').setAttribute('aria-labelledby', `admin-tab-${tab}`);
    const chartView = { modes, roomsTable, botLevel };
    $('admin-figures').innerHTML = stats ? adminFigures(stats, tab, period, chartView) : '';
    if (stats) mountCharts(adminCharts(stats, tab, period, chartView));
    $('admin-periods').hidden = tab !== 'statistics';
    for (const days of [7, 30] as const) {
      $(`admin-period-${days}`).textContent = t('admin.tracking.period', { days });
      $(`admin-period-${days}`).setAttribute('aria-pressed', String(period === days));
    }
    $('admin-go-statistics').hidden = tab !== 'home';
    const asOf = tab === 'feedback' ? feedback?.asOf() : (tab === 'connections' ? view?.connections : tab === 'playtest' ? view?.playtest : stats)?.asOf;
    $('admin-asof').textContent = asOf ? t('admin.asOf', { time: new Date(asOf).toLocaleString(getLang(), { timeZoneName: 'short' }) }) : '';
    $('admin-status').textContent = !allowed ? t('admin.denied') : view.status === 'ready' ? '' : t(`admin.${view.status}`);
    $('admin-figures').setAttribute('aria-busy', String(view?.status === 'loading'));
    const page = allowed ? view.accounts : null;
    const accountStatus = allowed ? view.accountsStatus : 'denied';
    $('admin-accounts').hidden = tab !== 'accounts';
    // A 429 waits out its Retry-After: Refresh stays off until the service ends the wait (#1655).
    $<HTMLButtonElement>('admin-refresh').disabled = !allowed || !!feedback?.busy() || [view?.status, accountStatus, view?.connectionsStatus, view?.playtestStatus].some(st => st === 'loading' || st === 'rate-limited');
    connections.render(tab === 'connections');
    playtest.render(tab === 'playtest');   // after Refresh: it may move the focus there
    if (feedback) feedback.render(tab === 'feedback'); else $('admin-feedback').hidden = tab !== 'feedback' || !allowed;
    $('admin-account-list').innerHTML = page ? `<dl>${page.accounts.map(a => `<div data-account-row><dt>${esc(a.accountId)}</dt>${accountName(a)}<dd>${a.lastOnlineAt === null ? esc(t('admin.accountList.unknown')) : `<time datetime="${esc(a.lastOnlineAt)}">${esc(new Date(a.lastOnlineAt).toLocaleString(getLang(), { timeZoneName: 'short' }))}</time>`}</dd></div>`).join('')}</dl>` : '';
    $('admin-account-list').setAttribute('aria-busy', String(accountStatus === 'loading'));
    $('admin-accounts-status').textContent = !allowed ? t('admin.denied') : accountStatus === 'ready' ? (page?.accounts.length ? '' : t('admin.accountList.empty')) : accountStatus === 'denied' ? t('admin.denied') : t(`admin.accountList.${accountStatus}`);
    $('admin-accounts-asof').textContent = page ? t('admin.accountList.asOf', { time: new Date(page.asOf).toLocaleString(getLang(), { timeZoneName: 'short' }) }) : '';
    $('admin-accounts-next').hidden = !page?.nextCursor;
    $<HTMLButtonElement>('admin-accounts-next').disabled = !allowed || accountStatus === 'loading';
    $<HTMLButtonElement>('admin-accounts-next').disabled ||= accountStatus === 'rate-limited';
  }
  function mountCharts(charts: ChartSpec[]): void {
    for (const c of charts) {
      const host = document.getElementById(c.spec.id);
      if (!host) continue;
      if (c.kind === 'pie') { mountPieChart(host, c.spec); continue; }
      mountLineChart(host, c.spec, id => {
        const mode = VISIT_MODES.find(m => m === id);
        if (!mode) return;
        if (!modes.delete(mode)) modes.add(mode);
        render();
        document.getElementById(c.spec.id)?.querySelector<HTMLElement>(`[data-chart-toggle="${mode}"]`)?.focus();
      });
    }
    for (const level of ['all', 0, 1, 2] as const) document.getElementById(`admin-bots-level-${level}`)?.addEventListener('click', () => {
      botLevel = level; render(); document.getElementById(`admin-bots-level-${level}`)?.focus();
    });
    document.getElementById('admin-rooms-switch')?.addEventListener('click', () => {
      roomsTable = !roomsTable; render(); $('admin-rooms-switch').focus();
    });
  }
  $('admin-back').addEventListener('click', back);
  function refresh(): void {
    if (!ctx.cloud?.admin.view.allowed) return;
    void ctx.cloud?.admin.refresh();
    if (accountsLoaded) void ctx.cloud?.admin.loadAccounts();
    connections.refresh(tab === 'connections');
    playtest.refresh();
    if (feedback) feedback.refresh(tab === 'feedback'); else if (tab === 'feedback') openFeedback();
  }
  $('admin-refresh').addEventListener('click', refresh);
  $('admin-go-statistics').addEventListener('click', () => { selectTab('statistics'); $('admin-tab-statistics').focus(); });
  for (const days of [7, 30] as const) $(`admin-period-${days}`).addEventListener('click', () => { period = days; render(); });
  $('admin-accounts-next').addEventListener('click', () => {
    const admin = ctx.cloud?.admin;
    if (admin?.view.allowed && admin.view.accountsStatus !== 'loading' && admin.view.accounts?.nextCursor) void admin.loadAccounts(admin.view.accounts.nextCursor);
  });
  function show(): void {
    if (!ctx.cloud?.admin.view.allowed) return;
    // Back from the viewer, by its button or the browser: the page as it was, without loading it again.
    if (feedback?.returning()) { ctx.router.show(ADMIN_DEF.id); render(); feedback.returned(); return; }
    tab = 'home'; period = 7; accountsLoaded = false; connections.reset(); playtest.reset(); feedback?.reset(); roomsTable = false; modes.clear(); botLevel = 'all';
    ctx.router.show(ADMIN_DEF.id); render(); refresh();
  }
  render();
  return { el, def: ADMIN_DEF, render, show, trialLeft() { ctx.router.show(ADMIN_DEF.id); render(); playtest.trialLeft(); } };
}
