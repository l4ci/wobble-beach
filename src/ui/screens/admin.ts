import type { AdminStats } from '../../../packages/shared';
import type { UiContext } from '../context';
import type { AdminUi } from '../contracts/admin';
import type { ScreenDef, ScreenRouter } from '../router';
import { insertCard, type ScreenHandle } from './types';
import { $, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { getLang, t, type TextKey } from '../../i18n';

const HTML = `<div id="m-admin" class="cv" hidden>
  <p id="admin-status" role="status" aria-live="polite"></p>
  <p id="admin-asof"></p>
  <div id="admin-figures"></div>
  <div class="actions">
    <button id="admin-refresh" data-i18n="admin.refresh"></button>
    <button id="admin-back" class="primary" data-i18n="screens.common.close"></button>
  </div>
</div>`;
export const ADMIN_DEF: ScreenDef = { id: 'm-admin', group: 'menu', primary: 'admin-back' };

/** Only known aggregate keys enter the screen; render zero as zero and unknown storage as unavailable. */
export function adminFigures(stats: AdminStats): string {
  function group(name: 'accounts' | 'devices' | 'storage', fields: readonly string[], hint?: TextKey): string {
    const values = stats[name] as unknown as Record<string, number | null>;
    const rows = fields.map(field => {
      const value = values[field];
      const formatted = value === null ? t('admin.unavailable') : value.toLocaleString(getLang());
      const display = field === 'databaseBytes' && value !== null ? t('admin.bytes', { value: formatted }) : formatted;
      return `<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;margin:8px 0"><dt style="overflow-wrap:anywhere">${esc(t(`admin.${name}.${field}` as TextKey))}</dt><dd style="margin:0;font-variant-numeric:tabular-nums">${esc(display)}</dd></div>`;
    }).join('');
    return `<section class="sect"><h3>${esc(t(`admin.${name}`))}</h3><dl>${rows}</dl>${hint ? `<p>${esc(t(hint))}</p>` : ''}</section>`;
  }
  return group('accounts', ['total', 'new7Days', 'new30Days', 'unknownCreatedAt'], 'admin.accountHint')
    + group('devices', ['guests', 'new7Days', 'new30Days'], 'admin.deviceHint')
    + group('storage', ['databaseBytes', 'documents', 'documentBytes', 'tombstones', 'accountDocuments', 'accountDocumentBytes', 'snapshots', 'snapshotBytes'])
    + roomFigures(stats.rooms);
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
    ($('admin-refresh') as HTMLButtonElement).disabled = !allowed || view?.status === 'loading';
  }
  $('admin-back').addEventListener('click', back);
  $('admin-refresh').addEventListener('click', () => { if (ctx.admin?.view.allowed) void ctx.admin.refresh(); });
  function show(): void {
    if (!ctx.admin?.view.allowed) return;
    ctx.router.show(ADMIN_DEF.id); render(); void ctx.admin.refresh();
  }
  render();
  return { el, def: ADMIN_DEF, render, show };
}
