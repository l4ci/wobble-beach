import { VISIT_MODES, type AdminStats, type VisitMode } from '@wobble/shared';
import type { AdminUi } from '../contracts/admin';
import type { ScreenDef, ScreenRouter } from '../router';
import { tabRow } from '../components/tab-row';
import { closeButton } from '../components/close-button';
import { insertCard, type ScreenHandle } from './types';
import { $, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { getLang, t, type TextKey } from '../../i18n';
import { ADMIN_FIELDS, adminFieldKey, visitModeKey, type AdminGroup } from '../text-keys';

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
  <button id="admin-go-statistics" class="btn" data-i18n="admin.home.statistics"></button>
  </div>
  ${closeButton('admin-back', 'screens.common.close')}
</div>`;
export const ADMIN_DEF: ScreenDef = { id: 'm-admin', group: 'menu', primary: 'admin-back' };

type AdminTab = 'home' | 'statistics' | 'accounts' | 'system';
const TABS: readonly AdminTab[] = ['home', 'statistics', 'accounts', 'system'];

/** One tile renderer for every admin panel, also exercised by the catalog cases. */
export function adminTile(label: string, value: string, marker = '', subline = ''): string {
  return `<div class="admin-tile"><dt>${esc(label)}</dt><dd ${marker}${value === t('admin.unavailable') ? ' data-unavailable' : ''}>${esc(value)}</dd>${subline ? `<small>${esc(subline)}</small>` : ''}</div>`;
}
const number = (value: number) => value.toLocaleString(getLang());
function readableBytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return t('admin.unavailable');
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB', 'ZiB', 'YiB'];
  let size = value, unit = 0;
  // Promote a unit when the displayed (rounded) number would reach 1024.
  while (unit < units.length - 1 && Math.round(size * (unit ? 10 : 1)) / (unit ? 10 : 1) >= 1024) { size /= 1024; unit++; }
  return `${size.toLocaleString(getLang(), { maximumFractionDigits: unit ? 1 : 0 })} ${units[unit]}`;
}

/** Only known aggregate keys enter the screen; zeros and unknowns stay distinct. */
export function adminFigures(stats: AdminStats, tab: AdminTab = 'home', period: 7 | 30 = 7): string {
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
  if (tab === 'statistics') return trackingFigures(stats.tracking, period);
  if (tab === 'accounts') return group('accounts', 'admin.accountHint') + group('devices', 'admin.deviceHint');
  return group('storage') + roomFigures(stats.rooms);
}

function trackingFigures(tracking: AdminStats['tracking'], period: 7 | 30): string {
  const title = `<h3>${esc(t('admin.tracking.title'))}</h3>`;
  if (!tracking || tracking.coverage === 'unavailable') return `<section id="admin-tracking" class="sect">${title}<p>${esc(t('admin.unavailable'))}</p></section>`;
  const tile = (label: string, value: number, marker = '') => adminTile(label, number(value), marker);
  const modes = (values: Record<VisitMode, number>) => VISIT_MODES.map(mode => tile(t(visitModeKey(mode)), values[mode])).join('');
  const p = tracking.periods.find(p => p.days === period);
  const figures = p ? `<section data-period="${p.days}">
    <h4>${esc(t('admin.tracking.period', { days: p.days }))}</h4>
    <dl class="admin-tiles">${tile(t('admin.tracking.visits'), p.visits, 'data-visits')}${tile(t('admin.tracking.direct'), p.directVisits)}${tile(t('admin.tracking.registrations'), p.registrations)}</dl>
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

function roomFigures(rooms: AdminStats['rooms']): string {
  if (!rooms) return `<section class="sect"><h3>${esc(t('admin.rooms'))}</h3><p>${esc(t('admin.unavailable'))}</p></section>`;
  const cell = (value: number | null) => value === null ? '—' : value.toLocaleString(getLang());
  const rows = rooms.days.map(day => `<tr><th scope="row" style="text-align:left;font-weight:normal">${esc(day.day)}</th><td>${esc(cell(day.code))}</td><td>${esc(cell(day.quick))}</td><td style="overflow-wrap:anywhere">${esc(t(`admin.rooms.day.${day.coverage}`))}</td></tr>`).join('');
  return `<section class="sect"><h3>${esc(t('admin.rooms'))}</h3>
    <dl class="admin-tiles">${adminTile(t('admin.rooms.current'), number(rooms.current))}</dl>
    <p>${esc(t('admin.rooms.hint'))}</p>
    <h4>${esc(t('admin.rooms.created'))}</h4>
    <p>${esc(rooms.since ? t('admin.rooms.since', { time: new Date(rooms.since).toLocaleString(getLang(), { timeZoneName: 'short' }) }) : t('admin.rooms.noSince'))}</p>
    <p>${esc(t(`admin.rooms.coverage.${rooms.coverage}`))}</p>
    <table style="width:100%;table-layout:fixed;font-size:13px;border-spacing:0 6px;font-variant-numeric:tabular-nums">
      <caption style="text-align:left">${esc(t('admin.rooms.caption'))}</caption>
      <thead><tr><th scope="col" style="text-align:left;width:32%">${esc(t('admin.rooms.day'))}</th><th scope="col" style="width:14%">${esc(t('admin.rooms.code'))}</th><th scope="col" style="width:14%">${esc(t('admin.rooms.quick'))}</th><th scope="col" style="width:40%">${esc(t('admin.rooms.status'))}</th></tr></thead>
      <tbody style="text-align:center">${rows}</tbody>
    </table>
  </section>`;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface AdminPorts {
  router: Pick<ScreenRouter, 'show'>;
  admin?: AdminUi;
}

export function mountAdmin(root: HTMLElement, ctx: AdminPorts, back: () => void): ScreenHandle & { show(): void } {
  const el = insertCard(root, ADMIN_DEF.id, HTML);
  let tab: AdminTab = 'home', period: 7 | 30 = 7, accountsLoaded = false;
  function selectTab(id: string): void {
    tab = id as AdminTab;
    render();
    if (tab === 'accounts' && !accountsLoaded && ctx.admin?.view.allowed) {
      accountsLoaded = true;
      void ctx.admin.loadAccounts();
    }
  }
  function render(): void {
    applyI18n(el);
    if (!el.hidden) $('m-title').textContent = t('admin.title');
    const view = ctx.admin?.view, allowed = !!view?.allowed;
    if (!allowed) accountsLoaded = false;
    const stats = allowed ? view.stats : null;
    tabRow($('admin-tabs'), TABS.map(id => ({ id, label: t(`admin.tab.${id}`), elId: `admin-tab-${id}`, controls: 'admin-panel' })), tab, selectTab);
    $('admin-panel').setAttribute('aria-labelledby', `admin-tab-${tab}`);
    $('admin-figures').innerHTML = stats ? adminFigures(stats, tab, period) : '';
    $('admin-periods').hidden = tab !== 'statistics';
    for (const days of [7, 30] as const) {
      $(`admin-period-${days}`).textContent = t('admin.tracking.period', { days });
      $(`admin-period-${days}`).setAttribute('aria-pressed', String(period === days));
    }
    $('admin-go-statistics').hidden = tab !== 'home';
    $('admin-asof').textContent = stats ? t('admin.asOf', { time: new Date(stats.asOf).toLocaleString(getLang(), { timeZoneName: 'short' }) }) : '';
    $('admin-status').textContent = !allowed ? t('admin.denied') : view.status === 'ready' ? '' : t(`admin.${view.status}`);
    $('admin-figures').setAttribute('aria-busy', String(view?.status === 'loading'));
    const page = allowed ? view.accounts : null;
    const accountStatus = allowed ? view.accountsStatus : 'denied';
    $('admin-accounts').hidden = tab !== 'accounts';
    $('admin-account-list').innerHTML = page ? `<dl>${page.accounts.map(a => `<div data-account-row><dt>${esc(a.accountId)}</dt><dd>${a.lastOnlineAt === null ? esc(t('admin.accountList.unknown')) : `<time datetime="${esc(a.lastOnlineAt)}">${esc(new Date(a.lastOnlineAt).toLocaleString(getLang(), { timeZoneName: 'short' }))}</time>`}</dd></div>`).join('')}</dl>` : '';
    $('admin-account-list').setAttribute('aria-busy', String(accountStatus === 'loading'));
    $('admin-accounts-status').textContent = !allowed ? t('admin.denied') : accountStatus === 'ready' ? (page?.accounts.length ? '' : t('admin.accountList.empty')) : accountStatus === 'denied' ? t('admin.denied') : t(`admin.accountList.${accountStatus}`);
    $('admin-accounts-asof').textContent = page ? t('admin.accountList.asOf', { time: new Date(page.asOf).toLocaleString(getLang(), { timeZoneName: 'short' }) }) : '';
    $('admin-accounts-next').hidden = !page?.nextCursor;
    $<HTMLButtonElement>('admin-accounts-next').disabled = !allowed || accountStatus === 'loading';
    $<HTMLButtonElement>('admin-refresh').disabled = !allowed || view?.status === 'loading' || accountStatus === 'loading';
  }
  $('admin-back').addEventListener('click', back);
  function refresh(): void {
    if (!ctx.admin?.view.allowed) return;
    void ctx.admin.refresh();
    if (accountsLoaded) void ctx.admin.loadAccounts();
  }
  $('admin-refresh').addEventListener('click', refresh);
  $('admin-go-statistics').addEventListener('click', () => { selectTab('statistics'); $('admin-tab-statistics').focus(); });
  for (const days of [7, 30] as const) $(`admin-period-${days}`).addEventListener('click', () => { period = days; render(); });
  $('admin-accounts-next').addEventListener('click', () => {
    const admin = ctx.admin;
    if (admin?.view.allowed && admin.view.accountsStatus !== 'loading' && admin.view.accounts?.nextCursor) void admin.loadAccounts(admin.view.accounts.nextCursor);
  });
  function show(): void {
    if (!ctx.admin?.view.allowed) return;
    tab = 'home'; period = 7; accountsLoaded = false;
    ctx.router.show(ADMIN_DEF.id); render(); refresh();
  }
  render();
  return { el, def: ADMIN_DEF, render, show };
}
