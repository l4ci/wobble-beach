import type { LibraryCase, SourceRef, StateExpectation } from '../types';
import type { AccountView } from '../../../src/ui/context';
import { cur, collection, demoStatsAdmin, serviceModel, setCurrent, type ServiceOptions, type Writable } from '../net-fixture';
import { t, type TextKey } from '../../../src/i18n';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const src = (file: string, symbol: string, selector?: string): SourceRef => ({ file: `src/ui/screens/${file}`, symbol, selector });
const cardRoot = (): HTMLElement => document.getElementById('cardwrap')!;
const NOTE = 'View fixture: the real screen renders a controlled AccountView/AccountSaveView; actions are captured as events. This is not a backend or session transition test.';
const accountSources = [src('account.ts', 'mountAccount / accountModel', '#m-account'), { file: 'src/ui/context.ts', symbol: 'AccountView / AccountSaveView' }];
const accountObligations = ['T4: signed-in transitions after a real magic link, cloud migration and conflict resolution happen in the service; only their views are catalogued.'];

async function mountAccountScreen(fixture: Parameters<LibraryCase['mount']>[0], options: ServiceOptions): Promise<void> {
  const [{ mountAccount }, svc] = await Promise.all([import('../../../src/ui/screens/account'), serviceModel(fixture, options)]);
  const handle = mountAccount(cardRoot(), svc.ctx, () => svc.emit('account.back'));
  svc.ctx.router.register(handle.def, handle.el);
  svc.ctx.router.show('m-account');
  handle.render();
  setCurrent({ ...svc, render: () => handle.render() });
}
const setView = (patch: Partial<Writable<AccountView>>) => (): void => { Object.assign(cur().accountView, patch); cur().render(); };
const setSaves = (patch: Record<string, unknown>) => (): void => { Object.assign(cur().saves ?? {}, patch); cur().render(); };
const account = (id: string, title: string, description: string, options: ServiceOptions, states: string[], expectations: StateExpectation[]): LibraryCase => ({
  id, title, group: 'Screens', description: `${description} ${NOTE}`, sources: accountSources, owners: ['m-account'], states, expectations, obligations: accountObligations,
  capabilities: 'Real account factory; email validity is the native input behavior; no network.', mount: fixture => mountAccountScreen(fixture, options),
});

const VIEW_STATUSES = ['idle', 'signed-out', 'sent', 'error', 'invalid-link', 'unavailable', 'rate-limited', 'cloud-deleted'] as const;
const DELETE_STATUSES = ['idle', 'sent', 'error', 'unavailable', 'rate-limited', 'deleted'] as const;
const SAVE_STATUSES = ['disabled', 'signed-out', 'choose', 'conflict', 'ready', 'pending', 'paused', 'device-bound', 'rate-limited', 'error', 'local-error'] as const;
const PLAYER = { accountId: 'acct-7', isAdmin: false, csrfToken: 'fixture' };

const accountCases: LibraryCase[] = [
  account('account-status', 'Account · every AccountView status', 'Each status text of the signed-out account card, selected by changing the controlled view.', { account: 'signed-out' },
    [...VIEW_STATUSES], VIEW_STATUSES.map((status): StateExpectation => ({
      state: status, selector: status === 'idle' ? '#account-status:empty' : '#account-status', text: status === 'idle' ? undefined : key(`account.${status}` as TextKey),
      act: setView({ status, busy: false }),
    }))),
  account('account-session', 'Account · identity and form visibility', 'Anonymous, player, admin, disabled and the invalid-link retry form.', { account: 'signed-out' },
    ['anonymous', 'player', 'admin', 'disabled', 'invalid-link-form'], [
      { state: 'anonymous', selector: '#account-identity', text: key('account.anonymous'), act: setView({ session: null, status: 'signed-out', enabled: true }) },
      { state: 'player', selector: '#account-identity', text: key('account.player', { id: 'acct-7' }), act: setView({ session: PLAYER, status: 'idle', enabled: true }) },
      { state: 'admin', selector: '#account-identity', text: key('account.admin', { id: 'acct-7' }), act: setView({ session: { ...PLAYER, isAdmin: true }, status: 'idle' }) },
      { state: 'disabled', selector: '#account-email:disabled', act: setView({ session: null, enabled: false, status: 'unavailable' }) },
      { state: 'invalid-link-form', selector: '#account-form:not([hidden]) #account-send', act: setView({ session: PLAYER, enabled: true, status: 'invalid-link' }) },
    ]),
  account('account-confirmation', 'Account · pending confirmation', 'A link was opened: the card offers the explicit confirm action; reading the session never consumes the link.',
    { account: 'signed-out', accountView: { pendingConfirmation: true } }, ['pending-confirmation'], [{ state: 'pending-confirmation', selector: '#account-confirmation:not([hidden]) #account-confirm' }]),
  account('account-busy', 'Account · busy', 'A request is in flight: the form, confirm and logout controls are disabled and the busy text shows.',
    { account: 'signed-out', accountView: { busy: true } }, ['busy'], [{ state: 'busy', selector: '#account-send:disabled' }, { state: 'busy', selector: '#account-status', text: key('account.busy') }]),
  account('account-deletion', 'Account · deletion request and final confirmation', 'Deletion section for a signed-in account: request, final confirmation, busy lock and hidden for a signed-out card.',
    { account: 'signed-in' }, ['request', 'confirm-final', 'busy', 'hidden-signed-out'], [
      { state: 'request', selector: '#account-delete-link:not([hidden]):not(:disabled)' },
      { state: 'confirm-final', selector: '#account-delete-final:not([hidden]) #account-delete-confirm', act: setView({ pendingDeletion: true }) },
      { state: 'busy', selector: '#account-delete-confirm:disabled', act: setView({ busy: true }) },
      { state: 'hidden-signed-out', selector: '#account-deletion[hidden]', act: setView({ busy: false, pendingDeletion: false, session: null, deletionStatus: 'idle', status: 'signed-out' }) },
    ]),
  account('account-deletion-status', 'Account · deletion status', 'Every deletionStatus notice below the deletion request.', { account: 'signed-in' },
    [...DELETE_STATUSES], DELETE_STATUSES.map((status): StateExpectation => ({
      state: status, selector: status === 'idle' ? '#account-delete-status:empty' : '#account-delete-status', text: status === 'idle' ? undefined : key(`account.delete.${status}` as TextKey),
      act: setView({ deletionStatus: status }),
    }))),
  account('account-save-status', 'Account · cloud save status', 'Every AccountSaveView status line; device-bound and disabled expose their extra action.', { account: 'signed-in' },
    [...SAVE_STATUSES], SAVE_STATUSES.flatMap((status): StateExpectation[] => [
      { state: status, selector: '#account-save-status', text: key(`account.save.${status}` as TextKey), act: setSaves({ status }) },
      ...(status === 'device-bound' ? [{ state: status, selector: '#account-new-device:not([hidden])' }] : []),
      ...(status === 'disabled' ? [{ state: status, selector: '#account-cloud-reactivate:not([hidden])' }] : []),
    ])),
  account('account-save-choose', 'Account · cloud save conflict', 'Local, device and account candidates plus another tab\'s local save, each with its summary and choose action.',
    { account: 'signed-in', saves: { status: 'conflict', candidates: [
      { source: 'local', collection: collection('Ada', 12) }, { source: 'device', collection: collection('Bo', 30) },
      { source: 'account', collection: collection('Cy', 7) }, { source: 'local', localId: 'tab-2', collection: collection('Di', 2) },
    ] } }, ['local', 'device', 'account', 'other-tab'], [
      { state: 'local', selector: '#account-use-local[data-source="local"]' }, { state: 'device', selector: '#account-use-device' },
      { state: 'account', selector: '#account-use-account' }, { state: 'other-tab', selector: '[data-local-id="tab-2"]' },
    ]),
  account('account-save-snapshots', 'Account · archive snapshots', 'Server snapshots with localized generated titles and a restore action.',
    { account: 'signed-in', saves: { status: 'ready', snapshots: [
      { id: 's1', name: 'local before revision 3', revision: 3, collection: collection('Ada', 12) },
      { id: 's2', name: 'Weekend', revision: 2, collection: collection('Ada', 5) },
    ] } }, ['snapshots-listed', 'generated-title'], [
      { state: 'snapshots-listed', selector: '[data-snapshot-id="s2"] [data-restore-id]' },
      { state: 'generated-title', selector: '[data-snapshot-id="s1"] b', text: () => t('account.save.beforeRevision', { source: t('account.save.source.local'), revision: 3 }) },
    ]),
];

// ---------------------------------------------------------------- Admin
const adminSources = [src('admin.ts', 'mountAdmin / adminFigures', '#m-admin'), { file: 'src/ui/context.ts', symbol: 'AdminView' }];
async function mountAdminScreen(fixture: Parameters<LibraryCase['mount']>[0], options: ServiceOptions): Promise<void> {
  const [{ mountAdmin }, svc] = await Promise.all([import('../../../src/ui/screens/admin'), serviceModel(fixture, options)]);
  const handle = mountAdmin(cardRoot(), svc.ctx, () => svc.emit('admin.back'));
  svc.ctx.router.register(handle.def, handle.el);
  svc.ctx.router.show('m-admin');
  handle.render();
  setCurrent({ ...svc, render: () => handle.render() });
}
const setAdmin = (patch: Record<string, unknown>) => (): void => { Object.assign(cur().adminView, patch); cur().render(); };
const adminCase = (id: string, title: string, description: string, states: string[], expectations: StateExpectation[]): LibraryCase => ({
  id, title, group: 'Screens', description: `${description} ${NOTE}`, sources: adminSources, owners: ['m-admin'], states, expectations,
  obligations: ['T4: the server-side role check and aggregate query are not exercised; role loss is shown as the denied view.'],
  capabilities: 'Real admin factory with fixture aggregates; no network.', mount: fixture => mountAdminScreen(fixture, {}),
});
const adminCases: LibraryCase[] = [
  adminCase('admin-status', 'Admin · every AdminView status', 'idle, loading (busy figures), ready, error and denied (role loss).', ['idle', 'loading', 'ready', 'error', 'denied'], [
    { state: 'idle', selector: '#admin-status', text: key('admin.idle'), act: setAdmin({ allowed: true, status: 'idle', stats: null }) },
    { state: 'loading', selector: '#admin-figures[aria-busy="true"]', act: setAdmin({ allowed: true, status: 'loading' }) },
    { state: 'loading', selector: '#admin-refresh:disabled' },
    { state: 'ready', selector: '#admin-status:empty', act: setAdmin({ allowed: true, status: 'ready', stats: demoStatsAdmin() }) },
    { state: 'error', selector: '#admin-status', text: key('admin.error'), act: setAdmin({ allowed: true, status: 'error' }) },
    { state: 'denied', selector: '#admin-status', text: key('admin.denied'), act: setAdmin({ allowed: false }) },
  ]),
  adminCase('admin-figures', 'Admin · aggregates', 'Accounts, devices, storage and rooms sections; an unknown storage value renders as unavailable.', ['accounts', 'devices', 'storage', 'rooms', 'unavailable-value'], [
    { state: 'accounts', selector: '#admin-figures section:nth-child(1) h3', text: key('admin.accounts') },
    { state: 'devices', selector: '#admin-figures section:nth-child(2) h3', text: key('admin.devices') },
    { state: 'storage', selector: '#admin-figures section:nth-child(3) h3', text: key('admin.storage') },
    { state: 'rooms', selector: '#admin-figures section:nth-child(4) h3', text: key('admin.rooms') },
    { state: 'unavailable-value', selector: '#admin-figures section:nth-child(3) div:first-child dd', text: key('admin.unavailable') },
  ]),
];

export const accountAdmin: LibraryCase[] = [...accountCases, ...adminCases];
