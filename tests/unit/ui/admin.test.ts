import { describe, expect, it } from 'vitest';

import { afterEach, vi } from 'vitest';
import { mountAdmin, adminFigures } from '../../../src/ui/screens/admin';
import { adminFeedbackCode } from '../../../src/ui/screens/admin-feedback';
import { setLang } from '../../../src/i18n';
import { backStep } from '../../../src/ui/menu-nav';
import type { AdminView } from '../../../src/ui/contracts/admin';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { AdminPorts } from '../../../src/ui/screens/admin';
// The fake DOM parses no markup, and the Numbers page looks up its rows: tests/visual/admin.spec.ts tests it in a browser.
vi.mock('../../../src/ui/screens/admin-numbers', () => ({ ADMIN_NUMBERS_HTML: '', mountAdminNumbers: () => ({ show() {}, render() {}, trialLeft() {} }) }));
const stats = { asOf: '2026-11-03T00:00:00.000Z', accounts: { total: 4, new7Days: 0, new30Days: 2, unknownCreatedAt: 1 }, devices: { guests: 3, new7Days: 1, new30Days: 2 }, storage: { databaseBytes: null, documents: 0, tombstones: 0, documentBytes: 0, accountDocuments: 0, accountDocumentBytes: 0 } };
afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });
function dom() {
  const appended = new Map<string, FakeNode>();
  const d = fakeDom({ hidden: true, extend: () => ({
    appendChild(child: unknown) { const element = child as FakeNode; appended.set(element.id, element); },
  }), document: { getElementById: (id: string): FakeNode => get(id) } });
  type FakeNode = ReturnType<typeof d.get>;
  const get = (id: string) => appended.get(id) ?? d.get(id);
  return { ...d, get };
}
function context(view: Pick<AdminView, 'allowed' | 'stats' | 'status'> & Partial<Pick<AdminView, 'accounts' | 'accountsStatus'>>) {
  const refresh = vi.fn(async () => {}), open = vi.fn(), show = vi.fn();
  const ctx = fakePorts<AdminPorts>({ cloud: { admin: { view: { accounts: null, accountsStatus: 'idle', connections: null, connectionsStatus: 'idle', playtest: null, playtestStatus: 'idle', playtestNumbers: null, playtestNumbersStatus: 'idle', ...view }, refresh, loadAccounts: vi.fn(async () => {}), loadConnections: vi.fn(async () => {}), loadPlaytest: vi.fn(async () => {}), loadPlaytestNumbers: vi.fn(async () => {}), savePlaytestNumbers: vi.fn(async () => 'failed' as const), feedback: vi.fn(() => Promise.reject(new Error('not here'))), open } }, router: { show }});
  return { ctx, refresh, open, show };
}
describe('224 admin screen', () => {
  it('1632 opens Home without fetching accounts, loads them once on selection and refreshes only loaded data', () => {
    const d = dom(), c = context({ allowed: true, stats, status: 'ready' });
    const screen = mountAdmin(d.root, c.ctx, () => {});
    screen.show();
    expect(c.ctx.cloud!.admin.loadAccounts).not.toHaveBeenCalled();
    expect(d.get('admin-figures').innerHTML).not.toContain('Registrierte Konten');
    d.get('admin-tab-accounts').fire('click');
    expect(c.ctx.cloud!.admin.loadAccounts).toHaveBeenCalledOnce();
    expect(d.get('admin-figures').innerHTML).toContain('Registrierte Konten');
    d.get('admin-tab-home').fire('click');
    d.get('admin-tab-accounts').fire('click');
    expect(c.ctx.cloud!.admin.loadAccounts).toHaveBeenCalledOnce();
    d.get('admin-refresh').fire('click');
    expect(c.ctx.cloud!.admin.loadAccounts).toHaveBeenCalledTimes(2);
    expect(d.get('admin-figures').innerHTML).toContain('Registrierte Konten');
    screen.show();
    expect(d.get('admin-figures').innerHTML).not.toContain('Registrierte Konten');
  });
  it('rejects direct opening for non-admins', () => {
    const d = dom(), c = context({ allowed: false, stats: null, status: 'denied' });
    const screen = mountAdmin(d.root, c.ctx, () => {}); screen.show();
    expect(c.show).not.toHaveBeenCalled(); expect(c.refresh).not.toHaveBeenCalled();
    expect(d.get('admin-figures').innerHTML).toBe('');
  });
  it('opens and offers refresh and keyboard back', () => {
    const d = dom(), c = context({ allowed: true, stats, status: 'ready' }), back = vi.fn();
    const screen = mountAdmin(d.root, c.ctx, back); screen.show(); expect(c.show).toHaveBeenCalledWith('m-admin'); expect(c.refresh).toHaveBeenCalledOnce();
    d.get('admin-refresh').fire('click'); expect(c.refresh).toHaveBeenCalledTimes(2);
    d.get('admin-back').fire('click'); expect(back).toHaveBeenCalledOnce();
    expect(backStep('m-admin', false)).toEqual({ click: 'admin-back' }); expect(screen.def.primary).toBe('admin-back');
  });
  it('clears figures on denial even after direct navigation and disables refresh', () => {
    const d = dom(), c = context({ allowed: true, stats, status: 'ready' }); const screen = mountAdmin(d.root, c.ctx, () => {});
    d.get('admin-tab-accounts').fire('click');
    expect(d.get('admin-figures').innerHTML).toContain('Registrierte Konten');
    c.ctx.cloud!.admin = { ...c.ctx.cloud!.admin, view: { ...c.ctx.cloud!.admin.view, allowed: false, stats, status: 'ready' } }; screen.render();
    expect(d.get('admin-figures').innerHTML).toBe(''); expect(d.get('admin-asof').textContent).toBe(''); expect(d.get('admin-refresh').disabled).toBe(true);
    d.get('admin-refresh').fire('click'); expect(c.refresh).not.toHaveBeenCalled();
  });
  it.each(['de', 'en'] as const)('shows translated aggregates, empty zeros, unavailable database, historical caveat and asOf in %s', lang => {
    setLang(lang); const d = dom(), c = context({ allowed: true, stats, status: 'ready' }); mountAdmin(d.root, c.ctx, () => {});
    const html = adminFigures(stats, 'accounts') + adminFigures(stats, 'system');
    expect(html).toContain(lang === 'de' ? 'Historische Konten' : 'Historical accounts'); expect(html).toContain(lang === 'de' ? 'Nicht verfügbar' : 'Unavailable');
    expect(html).toContain('>0</dd>'); expect(html).not.toContain('admin.'); expect(d.get('admin-asof').textContent).toContain(lang === 'de' ? 'Datenstand' : 'As of');
    expect(adminFigures(stats, 'accounts')).toContain(lang === 'de' ? 'Neue Geräte' : 'New devices');
  });
  it.each(['idle', 'loading', 'error'] as const)('announces %s without old figures', status => {
    const d = dom(), c = context({ allowed: true, stats: null, status }); mountAdmin(d.root, c.ctx, () => {});
    expect(d.get('admin-status').textContent.length).toBeGreaterThan(10); expect(d.get('admin-figures').innerHTML).toBe('');
    expect(d.get('admin-refresh').disabled).toBe(status === 'loading'); expect(d.get('admin-back').disabled).toBe(false);
  });
});

it('224 distinguishes current instance rooms from daily creations and visibly labels incomplete history', () => {
  const html = adminFigures({ ...stats, rooms: { current: 3, scope: 'instance', since: '2026-11-02T12:00:00.000Z', coverage: 'incomplete', days: [
    { day: '2026-11-01', code: null, quick: null, coverage: 'uninstrumented' },
    { day: '2026-11-02', code: 2, quick: 1, coverage: 'incomplete' },
    { day: '2026-11-03', code: 0, quick: 0, coverage: 'complete' },
  ] } }, 'system', 7, { roomsTable: true });
  expect(html).toContain('Signalisierungsräume'); expect(html).toContain('Serverinstanz');
  expect(html).toContain('Untergrenzen'); expect(html).toContain('Noch nicht erfasst');
  expect(html).toContain('2026-11-01'); expect(html).toContain('2026-11-03');
  expect(html).toContain('>0</td>'); expect(html).not.toContain('admin.');
});

it.each(['de', 'en'] as const)('224 unavailable room history never invents zeros in %s', lang => {
  setLang(lang);
  const html = adminFigures({ ...stats, rooms: { current: 7, scope: 'instance', since: null, coverage: 'unavailable', days: [
    { day: '2026-11-03', code: null, quick: null, coverage: 'unavailable' },
  ] } }, 'system', 7, { roomsTable: true });
  expect(html).toContain(lang === 'de' ? 'Erfassungsbeginn nicht verfügbar' : 'Recording start unavailable');
  expect(html).toContain(lang === 'de' ? 'Fehlende Werte sind keine Nullen' : 'Missing values are not zeros');
  expect(html).toContain('<td>—</td><td>—</td>'); expect(html).not.toContain('admin.');
});

it('949 renders live activity and both rolling windows from the shared catalog fixture', async () => {
  const { demoStatsAdmin } = await import('../../../tools/ui-library/net-fixture');
  setLang('en');
  const html = adminFigures(demoStatsAdmin(), 'statistics', 7) + adminFigures(demoStatsAdmin(), 'statistics', 30);
  expect(html).toContain('data-live-visitors');
  expect(html).toContain('Current visits');
  expect(html).toContain('data-period="7"');
  expect(html).toContain('data-period="30"');
  expect(html).toContain('search.example');
});

it.each(['de', 'en'] as const)('949 shows unavailable tracking without invented zeros in %s', lang => {
  setLang(lang);
  for (const tracking of [undefined, { coverage: 'unavailable' as const }]) {
    const html = adminFigures({ ...stats, tracking }, 'statistics');
    expect(html).toContain('id="admin-tracking"');
    expect(html).toContain(lang === 'de' ? 'Nicht verfügbar' : 'Unavailable');
    expect(html).not.toContain('data-live-visitors');
    expect(html).not.toContain('data-period=');
  }
});

it.each(['de', 'en'] as const)('995 shows full UUIDs, unknown times, paging and clears rows on denial in %s', async lang => {
  setLang(lang);
  const { demoAdminAccounts } = await import('../../../tools/ui-library/net-fixture');
  const d = dom(), loadAccounts = vi.fn(async () => {}), page = demoAdminAccounts();
  const c = context({ allowed: true, stats, status: 'ready', accounts: page, accountsStatus: 'ready' });
  c.ctx.cloud!.admin.loadAccounts = loadAccounts;
  const screen = mountAdmin(d.root, c.ctx, () => {});
  expect(d.get('admin-account-list').innerHTML).toContain(page.accounts[0].accountId);
  expect(d.get('admin-account-list').innerHTML).toContain(lang === 'de' ? 'Unbekannt' : 'Unknown');
  expect(d.get('admin-account-list').innerHTML).not.toContain('admin.');
  expect(d.get('admin-accounts-next').hidden).toBe(false);
  d.get('admin-accounts-next').fire('click'); expect(loadAccounts).toHaveBeenCalledWith(page.nextCursor);
  c.ctx.cloud!.admin = { ...c.ctx.cloud!.admin, view: { ...c.ctx.cloud!.admin.view, allowed: false } }; screen.render();
  expect(d.get('admin-account-list').innerHTML).toBe(''); expect(d.get('admin-accounts-next').hidden).toBe(true);
  d.get('admin-accounts-next').fire('click'); expect(loadAccounts).toHaveBeenCalledTimes(1);
});


it('1632 keeps the selected period and tab on refresh, with only that period rendered', async () => {
  const { demoStatsAdmin } = await import('../../../tools/ui-library/net-fixture');
  const d = dom(), c = context({ allowed: true, stats: demoStatsAdmin(), status: 'ready' });
  mountAdmin(d.root, c.ctx, () => {}).show();
  d.get('admin-go-statistics').fire('click');
  expect(d.get('admin-figures').innerHTML).toContain('data-period="7"');
  expect(d.get('admin-figures').innerHTML).not.toContain('data-period="30"');
  d.get('admin-period-30').fire('click');
  d.get('admin-refresh').fire('click');
  expect(d.get('admin-figures').innerHTML).toContain('data-period="30"');
  expect(d.get('admin-figures').innerHTML).not.toContain('data-period="7"');
  expect(c.ctx.cloud!.admin.loadAccounts).not.toHaveBeenCalled();
});

it('1632 keeps all six storage values and shows readable sizes plus exact bytes', () => {
  setLang('en');
  const html = adminFigures({ ...stats, storage: { ...stats.storage, databaseBytes: 1048576, documentBytes: 1024, accountDocumentBytes: 42 } }, 'system');
  const storage = html.split('</section>')[0];
  expect(storage.match(/class="admin-tile"/g)).toHaveLength(6);
  expect(storage).toContain('1 MiB'); expect(storage).toContain('1,048,576 bytes');
  expect(storage).toContain('1 KiB'); expect(storage).toContain('42 B');
});

it.each([
  [0, '0 B'], [1, '1 B'], [1023, '1,023 B'], [1024, '1 KiB'], [1536, '1.5 KiB'],
  [1048575, '1 MiB'], [1048576, '1 MiB'], [1024 ** 3 - 1, '1 GiB'],
  [1e18, '888.2 PiB'],
  [-1, 'Unavailable'], [NaN, 'Unavailable'], [Infinity, 'Unavailable'], [-Infinity, 'Unavailable'],
])('1632 byte boundaries: %s renders %s without an invalid exact-byte subline', (value, expected) => {
  setLang('en');
  const html = adminFigures({ ...stats, storage: { ...stats.storage, databaseBytes: value } }, 'system');
  const firstTile = html.slice(html.indexOf('<div class="admin-tile">'), html.indexOf('</div>') + 6);
  expect(firstTile).toContain(`>${expected}</dd>`);
  if (!Number.isFinite(value) || value < 0) expect(firstTile).not.toContain('<small>');
});

it('1632 lazy accounts reset on every opening and after role loss', () => {
  const d = dom(), c = context({ allowed: true, stats, status: 'ready' });
  const screen = mountAdmin(d.root, c.ctx, () => {});
  screen.show(); d.get('admin-tab-accounts').fire('click');
  expect(c.ctx.cloud!.admin.loadAccounts).toHaveBeenCalledTimes(1);
  screen.show();
  expect(c.ctx.cloud!.admin.loadAccounts).toHaveBeenCalledTimes(1);
  d.get('admin-refresh').fire('click');
  expect(c.ctx.cloud!.admin.loadAccounts).toHaveBeenCalledTimes(1);
  d.get('admin-tab-accounts').fire('click');
  expect(c.ctx.cloud!.admin.loadAccounts).toHaveBeenCalledTimes(2);
  c.ctx.cloud!.admin = { ...c.ctx.cloud!.admin, view: { ...c.ctx.cloud!.admin.view, allowed: false } }; screen.render();
  c.ctx.cloud!.admin = { ...c.ctx.cloud!.admin, view: { ...c.ctx.cloud!.admin.view, allowed: true, accounts: null, accountsStatus: 'idle' } }; screen.render();
  d.get('admin-tab-home').fire('click'); d.get('admin-refresh').fire('click');
  expect(c.ctx.cloud!.admin.loadAccounts).toHaveBeenCalledTimes(2);
  d.get('admin-tab-accounts').fire('click');
  expect(c.ctx.cloud!.admin.loadAccounts).toHaveBeenCalledTimes(3);
});

it('2374 renders older server rows unchanged and escapes published names', () => {
  setLang('en');
  const d = dom(), row = { accountId: '00000000-0000-4000-8000-000000000001', lastOnlineAt: null };
  const c = context({ allowed: true, stats, status: 'ready', accountsStatus: 'ready', accounts: { asOf: stats.asOf, accounts: [row], nextCursor: null } });
  const screen = mountAdmin(d.root, c.ctx, () => {});
  expect(d.get('admin-account-list').innerHTML).toBe(`<dl><div data-account-row><dt>${row.accountId}</dt><dd>Unknown</dd></div></dl>`);
  c.ctx.cloud!.admin = { ...c.ctx.cloud!.admin, view: { ...c.ctx.cloud!.admin.view, accounts: { asOf: stats.asOf, accounts: [{ ...row, name: '<img src=x>', publicId: 'AAAAAAAAAAAAAAAAAAAAAA', hidden: false }], nextCursor: null } } };
  screen.render();
  expect(d.get('admin-account-list').innerHTML).toContain('&lt;img src=x&gt;</a>');
  expect(d.get('admin-account-list').innerHTML).not.toContain('<img');
});

it('3007 the Connections tab loads its own data once, shows it with its time, and Refresh loads it again', () => {
  setLang('en');
  expect(adminFigures(stats, 'connections')).toBe('');
  const d = dom(), c = context({ allowed: true, stats, status: 'ready' }), admin = c.ctx.cloud!.admin;
  const connections = { asOf: '2026-12-28T10:00:00.000Z', relay: { active: 'cloudflare', cloudflare: 'ok', ownSingles: 0, since: '2026-12-28T00:00:00.000Z' }, month: null, outcomes: { days: 30, opened: 0, relayed: 0, minOpened: 100, failures: [] } };
  const screen = mountAdmin(d.root, c.ctx, () => {});
  screen.show(); expect(admin.loadConnections).not.toHaveBeenCalled();
  d.get('admin-tab-connections').fire('click'); d.get('admin-tab-home').fire('click'); d.get('admin-tab-connections').fire('click');
  expect(admin.loadConnections).toHaveBeenCalledOnce();
  Object.assign(admin.view, { connections, connectionsStatus: 'ready' }); screen.render();
  expect(d.get('admin-figures').innerHTML).toBe('');
  expect(d.get('admin-connections-body').innerHTML).toContain('Cloudflare');
  expect(d.get('admin-asof').textContent).toContain('12/28');
  d.get('admin-refresh').fire('click'); expect(admin.loadConnections).toHaveBeenCalledTimes(2);
  Object.assign(admin.view, { allowed: false }); screen.render();
  expect(d.get('admin-connections-body').innerHTML).toBe('');
  // The account was only busy: Refresh loads the open tab, and a closed one waits until it is opened.
  Object.assign(admin.view, { allowed: true, connections: null, connectionsStatus: 'idle' }); screen.render();
  d.get('admin-refresh').fire('click'); expect(admin.loadConnections).toHaveBeenCalledTimes(3);
  Object.assign(admin.view, { allowed: false }); screen.render(); Object.assign(admin.view, { allowed: true }); d.get('admin-tab-home').fire('click');
  d.get('admin-refresh').fire('click'); expect(admin.loadConnections).toHaveBeenCalledTimes(3);
});

it('2982 the Playtest tab shows its own data only, with their time', () => {
  setLang('en');
  expect(adminFigures(stats, 'playtest')).toBe('');
  const d = dom(), asOf = '2026-12-28T10:00:00.000Z';
  const votes = { asOf, votesOn: true, players: 0, matches: { bot: 0, online: 0 }, moves: { crouch: { up: 0, down: 0 }, spike: { up: 0, down: 0 }, dive: { up: 0, down: 0 } }, comments: [], nextCursor: null };
  const c = context({ allowed: true, stats, status: 'ready' });
  Object.assign(c.ctx.cloud!.admin.view, { playtest: votes, playtestStatus: 'ready' });
  const screen = mountAdmin(d.root, c.ctx, () => {});
  screen.show(); d.get('admin-tab-playtest').fire('click');
  expect(c.ctx.cloud!.admin.loadPlaytest).toHaveBeenCalledWith({});
  expect(d.get('admin-figures').innerHTML).toBe('');
  expect(d.get('admin-asof').textContent).toContain('2026');
  expect(d.get('admin-asof').textContent).toContain('12/28');
  d.get('admin-tab-home').fire('click');
  expect(d.get('admin-asof').textContent).toContain('11/3');
});

it('3096 the code of the Feedback tab comes at its first look; the tab says when it fails, and Refresh or the next look tries again', async () => {
  setLang('en');
  const d = dom(), c = context({ allowed: true, stats, status: 'ready' }), admin = c.ctx.cloud!.admin, section = d.get('admin-feedback');
  const port = { view: { allowed: true, ratings: { asOf: '2026-12-28T10:00:00.000Z', on: true, counts: [0, 0, 0, 0, 0], weeks: [] }, ratingsStatus: 'ready' as const, texts: null, textsStatus: 'idle' as const, bugs: null, bugsStatus: 'idle' as const }, loadRatings: vi.fn(async () => {}), loadMessages: vi.fn(async () => {}), watchReplay: vi.fn(async () => 'playing' as const) };
  const screen = mountAdmin(d.root, c.ctx, () => {});
  screen.show(); d.get('admin-refresh').fire('click'); expect(admin.feedback).not.toHaveBeenCalled();
  d.get('admin-tab-feedback').fire('click'); d.get('admin-refresh').fire('click');
  expect(section.innerHTML).toContain('Loading feedback …'); expect(section.hidden).toBe(false); expect(admin.feedback).toHaveBeenCalledOnce();
  await vi.waitFor(() => { expect(section.innerHTML).toContain('The feedback could not be loaded.'); });
  vi.mocked(admin.feedback).mockImplementation(() => Promise.resolve(adminFeedbackCode(port)));
  await vi.waitFor(() => { d.get('admin-refresh').fire('click'); expect(admin.feedback).toHaveBeenCalledTimes(2); });
  await vi.waitFor(() => { expect(port.loadRatings).toHaveBeenCalledOnce(); });
  d.get('admin-tab-home').fire('click'); d.get('admin-tab-feedback').fire('click'); expect(port.loadRatings).toHaveBeenCalledOnce();
  expect(d.get('admin-figures').innerHTML).toBe(''); expect(d.get('admin-asof').textContent).toContain('12/28');
  d.get('admin-refresh').fire('click'); expect(port.loadRatings).toHaveBeenCalledTimes(2); expect(admin.feedback).toHaveBeenCalledTimes(2);
});
