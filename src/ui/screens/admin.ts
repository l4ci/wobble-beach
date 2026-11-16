import { VISIT_MODES, type AdminStats, type VisitMode } from '@wobble/shared';
import type { AdminUi } from '../contracts/admin';
import type { ScreenDef, ScreenRouter } from '../router';
import { closeButton } from '../components/close-button';
import { insertCard, type ScreenHandle } from './types';
import { $, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { getLang, t, textKey, type TextKey } from '../../i18n';

const HTML = `<div id="m-admin" class="cv" hidden>
  <p id="admin-status" role="status" aria-live="polite"></p>
  <p id="admin-asof"></p>
  <div id="admin-figures"></div>
  <section id="admin-accounts" class="sect" hidden>
    <h3 data-i18n="admin.accountList.title"></h3>
    <p data-i18n="admin.accountList.hint"></p>
    <p id="admin-accounts-status" role="status" aria-live="polite"></p>
    <p id="admin-accounts-asof"></p>
    <div id="admin-account-list"></div>
    <button id="admin-accounts-next" data-i18n="admin.accountList.next" hidden></button>
  </section>
  <div class="actions">
    <button id="admin-refresh" data-i18n="admin.refresh"></button>
  </div>
  ${closeButton('admin-back', 'screens.common.close')}
</div>`;
export const ADMIN_DEF: ScreenDef = { id: 'm-admin', group: 'menu', primary: 'admin-back' };

/** Only known aggregate keys enter the screen; render zero as zero and unknown storage as unavailable. */
export function adminFigures(stats: AdminStats): string {
  function group(name: 'accounts' | 'devices' | 'storage', fields: readonly string[], hint?: TextKey): string {
    const values: Record<string, number | null> = stats[name];
    const rows = fields.map(field => {
      const value = values[field];
      const formatted = value === null ? t('admin.unavailable') : value.toLocaleString(getLang());
      const display = field === 'databaseBytes' && value !== null ? t('admin.bytes', { value: formatted }) : formatted;
      return `<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;margin:8px 0"><dt style="overflow-wrap:anywhere">${esc(t(textKey(`admin.${name}.${field}`)))}</dt><dd style="margin:0;font-variant-numeric:tabular-nums">${esc(display)}</dd></div>`;
    }).join('');
    return `<section class="sect"><h3>${esc(t(`admin.${name}`))}</h3><dl>${rows}</dl>${hint ? `<p>${esc(t(hint))}</p>` : ''}</section>`;
  }
  return trackingFigures(stats.tracking)
    + group('accounts', ['total', 'new7Days', 'new30Days', 'unknownCreatedAt'], 'admin.accountHint')
    + group('devices', ['guests', 'new7Days', 'new30Days'], 'admin.deviceHint')
    + group('storage', ['databaseBytes', 'documents', 'documentBytes', 'tombstones', 'accountDocuments', 'accountDocumentBytes'])
    + roomFigures(stats.rooms);
}

function trackingFigures(tracking: AdminStats['tracking']): string {
  const title = `<h3>${esc(t('admin.tracking.title'))}</h3>`;
  if (!tracking || tracking.coverage === 'unavailable') return `<section id="admin-tracking" class="sect">${title}<p>${esc(t('admin.unavailable'))}</p></section>`;
  const row = (label: string, value: number, marker = '') => `<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;margin:8px 0"><dt style="overflow-wrap:anywhere">${esc(label)}</dt><dd ${marker} style="margin:0;font-variant-numeric:tabular-nums">${esc(value.toLocaleString(getLang()))}</dd></div>`;
  const modes = (values: Record<VisitMode, number>) => VISIT_MODES.map(mode => row(t(textKey(`admin.tracking.${mode}`)), values[mode])).join('');
  const periods = tracking.periods.map(p => `<div data-period="${p.days}">
    <h4>${esc(t('admin.tracking.period', { days: p.days }))}</h4>
    <dl>${row(t('admin.tracking.visits'), p.visits, 'data-visits')}${row(t('admin.tracking.direct'), p.directVisits)}${row(t('admin.tracking.registrations'), p.registrations)}</dl>
    <h5>${esc(t('admin.tracking.matches'))}</h5><dl>${modes(p.matches)}</dl>
    <h5>${esc(t('admin.tracking.referrers'))}</h5>${p.referrers.length ? `<dl>${p.referrers.map(r => row(r.host, r.visits)).join('')}</dl>` : `<p>${esc(t('admin.tracking.none'))}</p>`}
  </div>`).join('');
  return `<section id="admin-tracking" class="sect">${title}
    <h4>${esc(t('admin.tracking.live'))}</h4>
    <dl>${row(t('admin.tracking.visitors'), tracking.live.visitors, 'data-live-visitors')}${row(t('admin.tracking.activeMatches'), tracking.live.matches.total, 'data-live-matches')}${modes(tracking.live.matches)}</dl>
    <p>${esc(t('admin.tracking.liveHint', { seconds: tracking.live.windowSeconds }))}</p>
    ${periods}<p>${esc(t('admin.tracking.hint'))}</p>
  </section>`;
}

function roomFigures(rooms: AdminStats['rooms']): string {
  if (!rooms) return '';
  const cell = (value: number | null) => value === null ? '—' : value.toLocaleString(getLang());
  const rows = rooms.days.map(day => `<tr><th scope="row" style="text-align:left;font-weight:normal">${esc(day.day)}</th><td>${esc(cell(day.code))}</td><td>${esc(cell(day.quick))}</td><td style="overflow-wrap:anywhere">${esc(t(`admin.rooms.day.${day.coverage}`))}</td></tr>`).join('');
  return `<section class="sect"><h3>${esc(t('admin.rooms'))}</h3>
    <p>${esc(t('admin.rooms.current'))}: <b>${esc(rooms.current.toLocaleString(getLang()))}</b></p>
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
  function render(): void {
    applyI18n(el);
    if (!el.hidden) $('m-title').textContent = t('admin.title');
    const view = ctx.admin?.view, allowed = !!view?.allowed;
    const stats = allowed ? view.stats : null;
    $('admin-figures').innerHTML = stats ? adminFigures(stats) : '';
    $('admin-asof').textContent = stats ? t('admin.asOf', { time: new Date(stats.asOf).toLocaleString(getLang(), { timeZoneName: 'short' }) }) : '';
    $('admin-status').textContent = !allowed ? t('admin.denied') : view.status === 'ready' ? '' : t(`admin.${view.status}`);
    $('admin-figures').setAttribute('aria-busy', String(view?.status === 'loading'));
    const page = allowed ? view.accounts : null;
    const accountStatus = allowed ? view.accountsStatus : 'denied';
    $('admin-accounts').hidden = !allowed;
    $('admin-account-list').innerHTML = page ? `<dl>${page.accounts.map(a => `<div data-account-row style="margin:12px 0"><dt style="overflow-wrap:anywhere;font-family:monospace">${esc(a.accountId)}</dt><dd style="margin:4px 0 0;font-variant-numeric:tabular-nums">${a.lastOnlineAt === null ? esc(t('admin.accountList.unknown')) : `<time datetime="${esc(a.lastOnlineAt)}">${esc(new Date(a.lastOnlineAt).toLocaleString(getLang(), { timeZoneName: 'short' }))}</time>`}</dd></div>`).join('')}</dl>` : '';
    $('admin-account-list').setAttribute('aria-busy', String(accountStatus === 'loading'));
    $('admin-accounts-status').textContent = !allowed ? '' : accountStatus === 'ready' ? (page?.accounts.length ? '' : t('admin.accountList.empty')) : accountStatus === 'denied' ? t('admin.denied') : t(`admin.accountList.${accountStatus}`);
    $('admin-accounts-asof').textContent = page ? t('admin.accountList.asOf', { time: new Date(page.asOf).toLocaleString(getLang(), { timeZoneName: 'short' }) }) : '';
    $('admin-accounts-next').hidden = !page?.nextCursor;
    $<HTMLButtonElement>('admin-accounts-next').disabled = !allowed || accountStatus === 'loading';
    $<HTMLButtonElement>('admin-refresh').disabled = !allowed || view?.status === 'loading' || accountStatus === 'loading';
  }
  $('admin-back').addEventListener('click', back);
  function refresh(): void {
    if (!ctx.admin?.view.allowed) return;
    void ctx.admin.refresh(); void ctx.admin.loadAccounts();
  }
  $('admin-refresh').addEventListener('click', refresh);
  $('admin-accounts-next').addEventListener('click', () => {
    const admin = ctx.admin;
    if (admin?.view.allowed && admin.view.accountsStatus !== 'loading' && admin.view.accounts?.nextCursor) void admin.loadAccounts(admin.view.accounts.nextCursor);
  });
  function show(): void {
    if (!ctx.admin?.view.allowed) return;
    ctx.router.show(ADMIN_DEF.id); render(); refresh();
  }
  render();
  return { el, def: ADMIN_DEF, render, show };
}
