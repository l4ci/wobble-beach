import type { AdminConnections } from '@wobble/shared/protocol';
import { getLang, t } from '../../i18n';
import { adminTile } from '../components/admin-tile';
import type { AdminUi } from '../contracts/admin';
import { $, esc } from '../dom';
import { connectFailureKey, connectReason, relayStateKey, type RelayStateName } from '../text-keys';

/** The Connections tab of the admin screen (#3007). */
export const ADMIN_CONNECTIONS_HTML = `<div id="admin-connections" hidden>
    <p id="admin-connections-status" role="status" aria-live="polite"></p>
    <div id="admin-connections-body"></div>
  </div>`;

const number = (n: number): string => n.toLocaleString(getLang(), { maximumFractionDigits: 1 });
/** Decimal gigabytes, as Cloudflare counts and bills them. An amount that would round to 0 is shown as below 0.1. */
const gigabytes = (bytes: number): string => t('admin.connections.gb', { value: bytes > 0 && bytes < 5e7 ? `< ${number(0.1)}` : number(bytes / 1e9) });
const p = (text: string, marker = ''): string => `<p${marker}>${esc(text)}</p>`;
const section = (id: string, title: string, body: string): string => `<section class="sect" data-connections="${id}"><h3>${esc(title)}</h3>${body}</section>`;

function stateOf({ active, cloudflare }: AdminConnections['relay']): RelayStateName {
  if (active === null) return 'none';
  if (active === 'cloudflare') return `cloudflare-${cloudflare ?? 'ok'}`;
  return cloudflare === null || cloudflare === 'ok' ? 'own' : `own-${cloudflare}`;
}
function relayPart({ relay, month }: AdminConnections, day: string): string {
  const state = stateOf(relay), access = state === 'cloudflare-starting' ? 'starting' : state === 'none' || state === 'cloudflare-failing' || state === 'cloudflare-no-key' || state === 'cloudflare-used-up' ? 'stopped' : 'on';
  const calm = state === 'cloudflare-ok' || state === 'own';
  return section('relay', t('admin.connections.relay'), `${p(t(relayStateKey(state), { date: month ? day : '' }), calm ? ' data-relay-state' : ' data-relay-state class="ac-note"')}
    <dl class="admin-tiles">${adminTile(t('admin.connections.active'), t(`admin.connections.active.${relay.active ?? 'none'}`), 'data-word')}${adminTile(t('admin.connections.access'), t(`admin.connections.access.${access}`), 'data-word')}
    ${relay.cloudflare === null ? '' : adminTile(t('admin.connections.singles'), number(relay.ownSingles), 'data-singles', t('admin.connections.since', { time: new Date(relay.since).toLocaleString(getLang(), { dateStyle: 'short', timeStyle: 'short' }) }))}</dl>
    ${p(t('admin.connections.relayHint'))}`);
}
const monthPart = (month: AdminConnections['month'], day: string): string => section('month', t('admin.connections.month'), month
  ? `<dl class="admin-tiles">${adminTile(t('admin.connections.estimate'), gigabytes(month.bytes), 'data-estimate')}${adminTile(t('admin.connections.limit'), gigabytes(month.limit))}${adminTile(t('admin.connections.resets'), day, '', t('admin.connections.utc'))}</dl>${p(t('admin.connections.monthHint'))}`
  : p(t('admin.connections.monthNone')));
function outcomesPart({ days, opened, relayed, minOpened, failures }: AdminConnections['outcomes']): string {
  const reasons = new Map<ReturnType<typeof connectReason>, number>();
  for (const f of failures) reasons.set(connectReason(f.reason), (reasons.get(connectReason(f.reason)) ?? 0) + f.count);
  const share = opened ? (relayed / opened).toLocaleString(getLang(), { style: 'percent', maximumFractionDigits: 1 }) : '–';
  return section('outcomes', t('admin.connections.outcomes', { days }), `${opened < minOpened ? p(t('admin.connections.unsure', { min: number(minOpened) }), ' class="ac-note"') : ''}
    <dl class="admin-tiles">${adminTile(t('admin.connections.share'), share, 'data-share', t('admin.connections.of', { relayed: number(relayed), opened: number(opened) }))}${adminTile(t('admin.connections.failed'), number(failures.reduce((n, f) => n + f.count, 0)), 'data-failed')}</dl>
    <h4>${esc(t('admin.connections.reasons'))}</h4>
    ${failures.length ? `<dl class="admin-referrers">${[...reasons].sort((a, b) => b[1] - a[1]).map(([reason, count]) => `<div><dt>${esc(t(connectFailureKey(reason)))}</dt><dd>${esc(number(count))}</dd></div>`).join('')}</dl>` : p(t('admin.connections.noFailures'))}
    ${p(t('admin.connections.outcomesHint'))}`);
}
export function adminConnectionFigures(c: AdminConnections): string {
  const day = c.month ? new Date(`${c.month.resets}T00:00:00Z`).toLocaleDateString(getLang(), { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '';
  return relayPart(c, day) + monthPart(c.month, day) + outcomesPart(c.outcomes);
}

/** Loads on the first look at the tab. Refresh loads it again, or for the first time if it is `open`: the account may have been busy before. */
export function mountAdminConnections(admin: () => AdminUi | undefined): { render(active: boolean): void; open(): void; refresh(open: boolean): void; reset(): void } {
  let loaded = false;
  const load = (): void => { loaded = true; void admin()?.loadConnections(); };
  return {
    render(active) {
      const view = admin()?.view, allowed = !!view?.allowed, status = allowed ? view.connectionsStatus : 'denied', data = allowed ? view.connections : null;
      if (!allowed) loaded = false;
      $('admin-connections').hidden = !active || !allowed;
      $('admin-connections-status').textContent = status === 'ready' ? '' : t(status === 'error' ? 'admin.connections.error' : status === 'loading' ? 'admin.connections.loading' : `admin.${status}`);
      $('admin-connections-body').innerHTML = data ? adminConnectionFigures(data) : '';
      $('admin-connections-body').setAttribute('aria-busy', String(status === 'loading'));
    },
    open() { if (!loaded && admin()?.view.allowed) load(); },
    refresh(open) { if (loaded || open) load(); },
    reset() { loaded = false; },
  };
}
