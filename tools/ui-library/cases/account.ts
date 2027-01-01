import { decl } from './account.decl';
import type { ReplayWatch } from '../../../src/ui/contracts/admin';
export { order } from './account.decl';
import type { FixtureContext, LibraryCase, StateExpectation } from '../types';
import { cardRoot, screenSrc as src } from '../case-setup';
import type { AdminPlaytestNumbers, AdminStats } from '@wobble/shared';
import { MOVES_STANDARD } from '../../../src/config/moves';
import type { PlaytestSave } from '../../../src/ui/contracts/admin';
import type { TrialNumbers } from '../../../src/ui/contracts/playtest';
import type { AccountView, SignOutOthersView } from '../../../src/ui/contracts/account';
import { cur, collection, demoAdminAccounts, demoAdminConnections, demoAdminPlaytest, demoAdminBugs, demoAdminFeedback, demoAdminRatings, demoStatsAdmin, serviceModel, setCurrent, type ServiceOptions, type Writable } from '../net-fixture';
import { click } from '../acts';
import { getLang, t, type TextKey } from '../../../src/i18n';
import { CONNECT_FAILURE_REASONS } from '@wobble/shared/protocol';
import { relayStateKey, type RelayStateName } from '../../../src/ui/text-keys';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const NOTE = 'View fixture: the real Account window for a controlled AccountView/AccountSaveView; actions are captured as events. This is not a backend or session transition test.';
const kontoSources = [src('account.ts', 'mountAccount / kontoModel / accountDeleteModel', '#m-account'), { file: 'src/ui/contracts/account.ts', symbol: 'AccountView / AccountSaveView' }];
const kontoObligations = ['Signed-in transitions after a real magic link, cloud migration and conflict resolution happen in the service; only their views are catalogued.', 'The frame denies clipboard writes: the copy button shows the failure toast; exact text and successful copying are pinned in tests/unit/ui/account.test.ts.'];

async function mountKonto(fixture: FixtureContext, options: ServiceOptions): Promise<void> {
  const [{ mountAccount }, svc] = await Promise.all([import('../../../src/ui/screens/account'), serviceModel(fixture, { profile: true, ...options })]);
  const account = mountAccount(cardRoot(), svc.ctx);
  svc.ctx.router.register(account.def, account.el);
  account.show();
  setCurrent({ ...svc, render: () => account.render() });
}
const setView = (patch: Partial<Writable<AccountView>>) => (): void => { Object.assign(cur().accountView, patch); cur().render(); };
const others = (stage: SignOutOthersView['stage'], problem: SignOutOthersView['problem'] = null) => setView({ busy: false, signOutOthers: { stage, problem } });
const setSaves = (patch: Record<string, unknown>) => (): void => { Object.assign(cur().saves ?? {}, patch); cur().render(); };
/** The cases whose controls live behind "Manage account" (#3260): they open it once. */
const UNFOLDED: ReadonlySet<string> = new Set(['account-sign-out-others', 'account-deletion', 'account-deletion-status']);
const account = (id: string, title: string, description: string, options: ServiceOptions, expectations: StateExpectation[]): LibraryCase => ({
  ...decl(id), title, group: 'Screens', description: `${description} ${NOTE}`, sources: kontoSources, owners: ['m-account'], expectations, obligations: kontoObligations,
  capabilities: 'Real Account window; email validity uses the shared account rule; no network.', mount: async fixture => {
    await mountKonto(fixture, options);
    if (UNFOLDED.has(id)) document.querySelector<HTMLButtonElement>('#account-manage-head')!.click();
  },
});

const VIEW_STATUSES = ['idle', 'signed-out', 'sent', 'email', 'error', 'invalid-link', 'wrong-browser', 'wrong-code', 'code-locked', 'code-expired', 'unavailable', 'rate-limited', 'cloud-deleted'] as const;
const DELETE_STATUSES = ['idle', 'sent', 'error', 'unavailable', 'rate-limited', 'deleted'] as const;
const SAVE_STATUSES = ['disabled', 'signed-out', 'conflict', 'ready', 'pending', 'paused', 'device-bound', 'rate-limited', 'error', 'local-error'] as const;
/** The status line the account model derives from AccountSaveView.status for a signed-in player (account.ts saveStatus). */
const SAVE_TEXT: Record<(typeof SAVE_STATUSES)[number], TextKey> = {
  disabled: 'account.status.disabled', 'signed-out': 'account.line.saving', conflict: 'account.status.conflict', ready: 'account.status.synced',
  pending: 'account.line.saving', paused: 'account.status.paused', 'device-bound': 'account.status.device-bound', 'rate-limited': 'account.status.saveRateLimited',
  error: 'account.status.saveError', 'local-error': 'account.status.local-error',
};
const EMAIL = 'ada@example.test';
const PLAYER = { accountId: 'acct-7', isAdmin: false, email: EMAIL, csrfToken: 'fixture' };
const DELETE_TEXT: Record<(typeof DELETE_STATUSES)[number], TextKey> = {
  idle: 'account.delete.text', sent: 'account.delete.sentText', error: 'account.delete.error', unavailable: 'account.delete.unavailable', 'rate-limited': 'account.delete.rate-limited', deleted: 'account.delete.deleted',
};

const conflictPair = {
  local: { source: 'local' as const, collection: collection('Ada', 12) },
  other: { source: 'account' as const, collection: collection('Cy', 7) },
};
/** The conflict popup: one modal in two steps, each in its own frame on white. */
let popupRender: () => void = () => {};
const saveConflictCase: LibraryCase = {
  ...decl('save-conflict'), presentation: 'atom', title: 'Save conflict · choose the save to keep', group: 'Feedback',
  description: 'The beach-board modal (#1720) shown when the save on this device and the account save differ: the ribbon says Konto (fits every language at 320px), the step title heads the body and wraps, two light save cards with their summaries and a Keep action each (side by side, stacked on a narrow phone), Decide later in the footer, then a confirm step that names the save that is deleted for good. Nothing is merged. Decide later closes it without a choice.',
  sources: [{ file: 'src/ui/components/save-conflict.ts', symbol: 'mountSaveConflict', selector: '#save-conflict' }, { file: 'src/ui/components/collection-summary.ts', symbol: 'collectionSummary', selector: '#save-conflict .sc-sum' }, { file: 'src/ui/contracts/account.ts', symbol: 'AccountSaveConflict' }],
  owners: ['save-conflict'],
  obligations: ['When the popup opens (menu only, once per conflict) is decided by the app host, and the deletion itself by the cloud service; the fixture only emits saves.resolve.'],
  capabilities: 'Real dialog and production styles; resolve and the Decide later hand-off are emitted as events, the view never changes.',
  expectations: [
    { state: 'selection', selector: '#save-conflict[open] [data-save="local"] [data-keep="local"]', role: 'button', text: key('account.save.keep') },
    { state: 'selection', selector: '#save-conflict[open] [data-save="other"] [data-keep="other"]', text: key('account.save.keep') },
    { state: 'selection', selector: '#save-conflict [data-act="later"]', text: key('account.save.later') },
    { state: 'confirm', selector: '#save-conflict[open] [data-act="confirm"]', role: 'button', text: key('account.save.confirmGo'), act: () => click('[data-keep="other"]') },
    { state: 'confirm', selector: '#save-conflict [data-act="back"]', text: key('account.save.back') },
    { state: 'tab', selector: '#save-conflict [data-save="other"] .sc-place', text: key('account.save.source.tab'), act: () => { const svc = cur(); (svc.saves as { conflict: unknown }).conflict = { local: conflictPair.local, other: { source: 'tab', collection: collection('Di', 2) } }; popupRender(); } },
  ],
  mount: fixture => mountSaveConflictCase(fixture, false),
};
async function mountSaveConflictCase(fixture: FixtureContext, guestImportNote: boolean): Promise<void> {
  const [{ mountSaveConflict }, svc] = await Promise.all([import('../../../src/ui/components/save-conflict'), serviceModel(fixture, { account: 'signed-in', saves: { status: 'conflict', conflict: conflictPair } })]);
  const popup = mountSaveConflict(document.body, svc.ctx, { onLater: () => svc.emit('saves.later'), ...(guestImportNote ? { guestImportNote: () => true } : {}) });
  popupRender = () => popup.render();
  setCurrent({ ...svc, render: () => popup.render() });
  popup.open();
}
/** The same popup once the server owns the economy (#1347): one more line says guest gold and items are not imported. */
const saveConflictEconomyLiveCase: LibraryCase = {
  ...decl('save-conflict-economy-live'), presentation: 'atom', title: 'Save conflict · economy live: guest gold is not imported', group: 'Feedback',
  description: 'The save-conflict popup when the save reply says the economy is live (#1347): the selection step adds one line under the text, saying guest gold and items are not carried over into the account. The confirm step, the buttons and the focus order are unchanged.',
  sources: [{ file: 'src/ui/components/save-conflict.ts', symbol: 'mountSaveConflict / SaveConflictOptions.guestImportNote', selector: '#save-conflict .sc-note' }, { file: 'src/app/account-service.ts', symbol: 'guestImportNoteOf' }, { file: 'src/ui/contracts/account.ts', symbol: 'AccountSaveReply' }],
  owners: ['save-conflict'],
  obligations: ['Which save reply says live is decided by the server (plan T2 of #1347) and read by the account cloud; the fixture sets the option to true.'],
  capabilities: 'Real dialog and production styles with the option on; resolve and Decide later are emitted as events, the view never changes.',
  expectations: [
    { state: 'selection', selector: '#save-conflict[open] .sc-note', text: key('account.save.guestImportNote') },
    { state: 'selection', selector: '#save-conflict [data-act="later"]', text: key('account.save.later') },
    { state: 'confirm', selector: '#save-conflict[open] [data-act="confirm"]', role: 'button', text: key('account.save.confirmGo'), absent: '#save-conflict .sc-note', act: () => click('[data-keep="other"]') },
  ],
  mount: fixture => mountSaveConflictCase(fixture, true),
};

const accountCases: LibraryCase[] = [
  account('account-status', 'Account · every AccountView status', 'Each status line of the signed-out Account window, selected by changing the controlled view; idle is the picture that says what an account is for.', { account: 'signed-out' },
     VIEW_STATUSES.map((status): StateExpectation => status === 'idle'
      ? { state: status, selector: '#account-hero:not([hidden]) h3', text: key('account.guest.title'), absent: '#account-state:not([hidden])', act: setView({ status, busy: false }) }
      : { state: status, selector: '#account-status', text: key(`account.status.${status}` as TextKey), act: setView({ status, busy: false }) })),
  account('account-session', 'Account · identity and invalid-link retry', 'Guest, player with and without a number, chosen board profile, admin, service disabled and the invalid-link retry form.', { account: 'signed-out', board: {} },
     [
      { state: 'anonymous', selector: '#account-hero:not([hidden]) .ac-hero .ac-pitch-text', text: key('account.guest.text'), absent: '#account-tag:not([hidden]), #account-who:not([hidden])', act: setView({ session: null, status: 'signed-out', enabled: true }) },
      { state: 'player', selector: '#account-identity', text: key('account.identity.signedIn', { email: EMAIL }), absent: '#account-tag:not([hidden])', act: setView({ session: PLAYER, status: 'idle', enabled: true }) },
      { state: 'player', selector: '#account-manage-head[aria-expanded=false]', absent: '#account-manage-body:not([hidden])' },
      { state: 'player', selector: '#account-hero:not([hidden]) .ac-own .me-name' },
      { state: 'tagged', selector: '#account-tag-value', text: 'Ada#4821', act: setView({ session: { ...PLAYER, tag: 4821 }, status: 'idle', enabled: true }) },
      { state: 'tagged', selector: '#account-tag-copy', role: 'button', text: key('account.tag.copy') },
      { state: 'tagged-chosen', selector: '#account-tag-value', text: 'Bo#4821', act: async () => { Object.assign(cur().accountView, { session: { ...PLAYER, tag: 4821 }, status: 'idle', enabled: true }); await cur().ctx.cloud!.board.choose('p-bo'); cur().render(); } },
      { state: 'admin', selector: '#account-identity', text: () => t('account.identity.signedIn', { email: EMAIL }) + t('account.identity.adminSuffix'), act: setView({ session: { ...PLAYER, isAdmin: true }, status: 'idle' }) },
      { state: 'disabled', selector: '#account-email:disabled', act: setView({ session: null, enabled: false, status: 'unavailable' }) },
      { state: 'invalid-link-form', selector: '#account-form:not([hidden]) #account-send', text: key('account.resend'), act: setView({ session: PLAYER, enabled: true, status: 'invalid-link' }) },
      // A deletion under way opens "Manage account" by itself; closed by the player, its line says what waits (#3260).
      { state: 'deletion-waiting', selector: '#account-manage-head[aria-expanded=true]', also: '#account-del-go', act: setView({ session: PLAYER, status: 'idle', pendingDeletion: true }) },
      { state: 'deletion-noted', selector: '#account-manage-sub.fold-note', text: key('account.manage.confirm'), act: () => {
        setView({ session: PLAYER, status: 'idle', pendingDeletion: true })();
        if (document.querySelector('#account-manage-head')?.getAttribute('aria-expanded') === 'true') click('#account-manage-head');
      } },
    ]),
  account('account-form', 'Account · e-mail form modes', 'KontoModel.form: send for a guest, resend after a request, hidden once signed in.', { account: 'signed-out' },
     [
      { state: 'send', selector: '#account-form:not([hidden]) #account-send', text: key('account.send') },
      { state: 'resend', selector: '#account-form:not([hidden]) #account-send', text: key('account.resend'), act: setView({ status: 'sent' }) },
      { state: 'hidden', selector: '#account-form[hidden]', act: setView({ session: PLAYER, status: 'idle' }) },
    ]),
  account('account-confirmation', 'Account · pending confirmation', 'A link was opened: the status line offers the explicit confirm action; reading the session never consumes the link.',
    { account: 'signed-out', accountView: { pendingConfirmation: true } }, [
      { state: 'pending-confirmation', selector: '#account-status [data-action="confirm"]', text: key('account.action.confirm') },
      { state: 'pending-confirmation', selector: '#account-status', text: key('account.status.pending') },
    ]),
  account('account-sign-out-refused', 'Account · finish the save choice before signing out', 'A refused logout keeps the conflict action and explains how to finish signing out.',
    { account: 'signed-in', accountView: { status: 'save-choice-pending' }, saves: { status: 'conflict', conflict: conflictPair } }, [
      { state: 'save-choice-pending', selector: '#account-status', text: key('account.status.save-choice-pending') },
      { state: 'save-choice-pending', selector: '#account-status small', text: key('account.status.save-choice-pending.hint') },
      { state: 'save-choice-pending', selector: '#account-status [data-action="resolve"]:not(:disabled)', text: key('account.action.resolve'), absent: '#account-status [data-action="refresh"]' },
    ]),
  account('account-sign-out-unsent', 'Account · a change still waits before signing out', 'The first sign-out stops with a warning when the latest change could not be sent; a second one goes through.',
    { account: 'signed-in', accountView: { status: 'unsent-changes' }, saves: { status: 'error' } }, [
      { state: 'unsent-changes', selector: '#account-status', text: key('account.status.unsent-changes') },
      { state: 'unsent-changes', selector: '#account-status small', text: key('account.status.unsent-changes.hint') },
    ]),
  account('account-code', 'Account · sign-in code field', 'The code from the mail: the field shows while a mail is on its way and after a wrong code, locks while busy, and is gone once the code is locked or expired (the form then asks for a new mail).', { account: 'signed-out' },
     [
      { state: 'code-field', selector: '#account-code-form:not([hidden]) #account-code', also: '#account-code-send', act: setView({ status: 'sent', busy: false }) },
      { state: 'code-wrong', selector: '#account-code-form:not([hidden]) #account-code:not(:disabled)', act: setView({ status: 'wrong-code', busy: false }) },
      { state: 'code-wrong', selector: '#account-status', text: key('account.status.wrong-code') },
      { state: 'code-locked', selector: '#account-code-form[hidden]', act: setView({ status: 'code-locked', busy: false }) },
      { state: 'code-locked', selector: '#account-form:not([hidden]) #account-send', text: key('account.send') },
      { state: 'code-busy', selector: '#account-code:disabled', also: '#account-code-send:disabled', act: setView({ status: 'sent', busy: true }) },
    ]),
  account('account-busy', 'Account · busy', 'A request is in flight: the form, logout and status actions are disabled.',
    { account: 'signed-out', accountView: { busy: true } }, [{ state: 'busy', selector: '#account-send:disabled' }, { state: 'busy', selector: '#account-email:disabled' }, { state: 'busy', selector: '#account-logout:disabled' }]),
  account('account-sign-out-others', 'Account · sign out other devices', 'The link under the account, the code request, then the code with the warning beside the final button, each problem, the unknown result after a lost answer, and the end (#2649). Sign out at the top stays the ordinary logout of this device.',
    { account: 'signed-in' }, [
      { state: 'closed', selector: '#account-others:not([hidden]):not(:disabled)', text: key('account.others.link'), absent: '#account-others-box:not([hidden])', act: others('idle') },
      { state: 'request', selector: '#account-others-go:not(:disabled)', text: key('account.others.request'), focused: true, act: () => click('#account-others') },
      { state: 'request', selector: '#account-others-text', text: key('account.others.text'), absent: '#account-others-warning:not([hidden])' },
      { state: 'request-failed', selector: '#account-others-problem:not([hidden])', text: key('account.others.failed'), act: others('idle', 'failed') },
      { state: 'code-locked', selector: '#account-others-problem:not([hidden])', text: key('account.status.code-locked.hint'), absent: '#account-others-field:not([hidden])', act: others('idle', 'code-locked') },
      { state: 'code-expired', selector: '#account-others-problem:not([hidden])', text: key('account.status.code-expired.hint'), absent: '#account-others-field:not([hidden])', act: others('idle', 'code-expired') },
      { state: 'code', selector: '#account-others-warning:not([hidden])', text: key('account.others.warning'), act: others('code') },
      { state: 'code', selector: '#account-others-field:not([hidden]) #account-others-code' },
      { state: 'code', selector: '#account-others-cancel', text: key('screens.common.cancel') },
      { state: 'code', selector: '#account-others-go', text: key('account.others.link') },
      { state: 'wrong-code', selector: '#account-others-problem:not([hidden])', text: key('account.status.wrong-code.hint'), act: others('code', 'wrong-code') },
      { state: 'rate-limited', selector: '#account-others-problem:not([hidden])', text: key('account.status.rate-limited.hint'), act: others('code', 'rate-limited') },
      { state: 'code-failed', selector: '#account-others-problem:not([hidden])', text: key('account.others.failed'), act: others('code', 'failed') },
      { state: 'unknown-result', selector: '#account-others-problem:not([hidden])', text: key('account.others.unknown'), absent: '#account-others-text:not([hidden])', act: others('code', 'unknown') },
      { state: 'unknown-result', selector: '#account-others-go:not(:disabled)', text: key('account.others.link') },
      { state: 'refused-after-unknown', selector: '#account-others-text:not([hidden])', text: key('account.others.unsettled'), act: setView({ busy: false, signOutOthers: { stage: 'code', problem: 'wrong-code', unsettled: true } }) },
      { state: 'refused-after-unknown', selector: '#account-others-problem:not([hidden])', text: key('account.status.wrong-code.hint') },
      { state: 'busy', selector: '#account-others-go:disabled', also: '#account-others-cancel:disabled', act: setView({ busy: true, signOutOthers: { stage: 'code', problem: null } }) },
      { state: 'done', selector: '#account-others-text', text: key('account.others.done'), absent: '#account-others-go:not([hidden])', act: others('done') },
      { state: 'done', selector: '#account-others-cancel', text: key('account.delete.hide') },
      { state: 'hidden-signed-out', selector: '#account-others-row[hidden]', act: setView({ busy: false, session: null, status: 'signed-out', signOutOthers: { stage: 'idle', problem: null } }) },
    ]),
  account('account-deletion', 'Account · deletion box stages', 'AccountDeleteModel stages: request (red link), sent, final confirmation, error, deleted; busy lock and hidden for a signed-out card.',
    { account: 'signed-in' }, [
      { state: 'request', selector: '#account-manage-head[aria-expanded=true]', text: () => t('account.manage') + t('account.manage.sub') },
      { state: 'request', selector: '#account-del:not([hidden]):not(:disabled)', absent: '#account-del-box:not([hidden])' },
      { state: 'sent', selector: '#account-del-text', text: key('account.delete.sentText'), act: setView({ deletionStatus: 'sent' }) },
      { state: 'sent', selector: '#account-del-cancel', text: key('account.delete.hide'), absent: '#account-del-go:not([hidden])' },
      { state: 'final', selector: '#account-del-go:not([hidden]):not(:disabled)', text: key('account.delete.final'), act: setView({ deletionStatus: 'idle', pendingDeletion: true }) },
      { state: 'final', selector: '#account-del-text', text: key('account.delete.finalText') },
      { state: 'error', selector: '#account-del-text', text: key('account.delete.error'), act: setView({ pendingDeletion: false, deletionStatus: 'error' }) },
      { state: 'error', selector: '#account-del-go:not([hidden])', text: key('account.delete.request') },
      { state: 'deleted', selector: '#account-del-text', text: key('account.delete.deleted'), act: setView({ deletionStatus: 'deleted' }) },
      { state: 'deleted', selector: '#account-del-cancel[hidden]' },
      { state: 'busy', selector: '#account-del-go:disabled', act: setView({ busy: true, deletionStatus: 'idle', pendingDeletion: true }) },
      { state: 'hidden-signed-out', selector: '#account-deletion[hidden]', act: setView({ busy: false, pendingDeletion: false, session: null, deletionStatus: 'idle', status: 'signed-out' }) },
    ]),
  account('account-deletion-status', 'Account · deletion status', 'Every deletionStatus text inside the deletion box.', { account: 'signed-in' },
     DELETE_STATUSES.map((status): StateExpectation => ({
      state: status, selector: '#account-del-text', text: key(DELETE_TEXT[status]), act: setView({ deletionStatus: status }),
    }))),
  account('account-save-status', 'Account · cloud save status', 'Every AccountSaveView status line; device-bound, disabled and the failure states expose their one action, a conflict offers the choose action.', { account: 'signed-in' },
     SAVE_STATUSES.flatMap((status): StateExpectation[] => [
      { state: status, selector: '#account-status', text: key(SAVE_TEXT[status]), act: setSaves({ status }) },
      ...(status === 'device-bound' ? [{ state: status, selector: '#account-status [data-action="connect"]', text: key('account.action.connect') }] : []),
      ...(status === 'disabled' ? [{ state: status, selector: '#account-status [data-action="reactivate"]', text: key('account.action.reactivate') }] : []),
      ...(status === 'paused' ? [{ state: status, selector: '#account-status [data-action="refresh"]', text: key('account.action.refresh') }] : []),
      ...(status === 'conflict' ? [{ state: status, selector: '#account-status [data-action="resolve"]', text: key('account.action.resolve') }] : []),
    ])),
  saveConflictCase,
  saveConflictEconomyLiveCase,
];

// ---------------------------------------------------------------- Admin
/** Literal verification-day aggregates relative to demoStatsAdmin's 2026-11-07 asOf. */
const demoBotStats = (): AdminStats => ({ ...demoStatsAdmin(), bots: { window: 'utc-days', minMatches: 10, days: [
  { day: '2026-11-06', personality: 'classic', level: 0, matches: 20, playerWins: 15 },
  { day: '2026-11-07', personality: 'classic', level: 0, matches: 20, playerWins: 5 },
  { day: '2026-11-06', personality: 'smasher', level: 2, matches: 10, playerWins: 2 },
  { day: '2026-11-07', personality: 'smasher', level: 2, matches: 10, playerWins: 4 },
  { day: '2026-11-05', personality: 'wall', level: 1, matches: 3, playerWins: 1 },
  { day: '2026-10-20', personality: 'classic', level: 0, matches: 20, playerWins: 20 },
] } });
const adminSources = [src('admin.ts', 'mountAdmin / adminFigures', '#m-admin'), { file: 'src/ui/contracts/admin.ts', symbol: 'AdminView' }];
async function mountAdminScreen(fixture: Parameters<LibraryCase['mount']>[0], options: ServiceOptions, tab = 'home'): Promise<void> {
  const [{ mountAdmin }, svc] = await Promise.all([import('../../../src/ui/screens/admin'), serviceModel(fixture, options)]);
  const handle = mountAdmin(cardRoot(), svc.ctx, () => svc.emit('admin.back'));
  svc.ctx.router.register(handle.def, handle.el);
  svc.ctx.router.show('m-admin');
  handle.render();
  setCurrent({ ...svc, render: () => handle.render() });
  // Model the service notification after refresh so interaction checks also cover a redraw.
  const admin = svc.ctx.cloud!.admin;
  if (!admin) throw new Error('Admin fixture missing');
  const refresh = admin.refresh.bind(admin);
  admin.refresh = async () => { await refresh(); handle.render(); };
  click(`#admin-tab-${tab}`);
  if (tab === 'feedback') await import('../../../src/ui/screens/admin-feedback').then(() => new Promise(done => { setTimeout(done); }));   // a part of its own too
  if (tab === 'playtest') await import('../../../src/ui/screens/admin-numbers').then(() => new Promise(done => { setTimeout(done); }));   // the Numbers page is a part of its own
}
const setAdmin = (patch: Record<string, unknown>) => (): void => { Object.assign(cur().adminView, patch); cur().render(); };
/** Opens a page of the Feedback tab with the demo data, changed by `patch`. */
const feedbackPage = (page: string, patch: Record<string, unknown>) => (): void => { Object.assign(cur().feedbackView, patch); setAdmin({ allowed: true })(); click(`#admin-feedback-pages [data-page="${page}"]`); };
/** Selects the replay of the first report; `answer` says how that ends. Leaving the tab for a moment ends an earlier wait. */
const watchReplay = (answer: () => Promise<ReplayWatch>) => (): void => {
  setAdmin({ allowed: false })(); feedbackPage('bugs', { bugs: demoAdminBugs() })();
  cur().adminFeedback.watchReplay = answer;
  click('#admin-feedback-body [data-replay]');
};
const FULL = { bytes: 350_000_000_000, limit: 350_000_000_000, resets: '2027-01-01' };
type Connections = ReturnType<typeof demoAdminConnections>;
const setConnections = ({ relay, month, outcomes }: { relay?: Partial<Connections['relay']>; month?: Connections['month']; outcomes?: Partial<Connections['outcomes']> } = {}) => (): void => {
  const demo = demoAdminConnections();
  setAdmin({ allowed: true, connectionsStatus: 'ready', connections: { ...demo, relay: { ...demo.relay, ...relay }, month: month === undefined ? demo.month : month, outcomes: { ...demo.outcomes, ...outcomes } } })();
};
const relayState = (state: RelayStateName) => (): string => t(relayStateKey(state), { date: new Date('2027-01-01').toLocaleDateString(getLang(), { day: 'numeric', month: 'short', timeZone: 'UTC' }) });
/** Types into the field of a number, as an admin does. */
const VOTES = (crouch: number[], spike: number[], dive: number[]) => ({ crouch: { up: crouch[0]!, down: crouch[1]! }, spike: { up: spike[0]!, down: spike[1]! }, dive: { up: dive[0]!, down: dive[1]! } });
/** Set 1 without a change, or three saved sets with their votes (#3065). */
const demoNumbers = (saved: boolean): AdminPlaytestNumbers => {
  const two = { ...MOVES_STANDARD, diveLength: 240 }, three = { ...two, spikePower: 1.7, spikeCooldown: 150 }, asOf = '2026-12-28T14:30:00.000Z';
  const old = [{ set: 1, players: 12, moves: VOTES([9, 3], [9, 0], [4, 8]), matches: { bot: 30, online: 16 } }, { set: null, players: 5, moves: VOTES([3, 2], [4, 1], [2, 2]), matches: { bot: 21, online: 4 } }];
  if (!saved) return { asOf, active: { no: 1, numbers: MOVES_STANDARD }, log: [], sets: old };
  return { asOf, active: { no: 3, numbers: three },
    log: [{ set: 3, numbers: three, at: '2026-12-28T13:10:00.000Z', accountId: '00000000-0000-4000-8000-000000000001', name: 'Mika' }, { set: 2, numbers: two, at: '2026-12-27T18:05:00.000Z', accountId: null, name: null }],
    sets: [{ set: 3, players: 0, moves: VOTES([0, 0], [0, 0], [0, 0]), matches: { bot: 6, online: 1 } }, { set: 2, players: 15, moves: VOTES([10, 5], [14, 1], [13, 2]), matches: { bot: 50, online: 21 } }, ...old] };
};
const numbersPage = (saved: boolean): void => { setAdmin({ allowed: true, playtestNumbers: demoNumbers(saved), playtestNumbersStatus: 'ready' })(); click('#admin-playtest-view [data-view="numbers"]'); };
/** The next save ends like this. */
const saveEnds = (how: PlaytestSave) => async (): Promise<void> => {
  numbersPage(false);
  cur().ctx.cloud!.admin!.savePlaytestNumbers = () => { if (how === 'saved') Object.assign(cur().adminView, { playtestNumbers: demoNumbers(true) }); return Promise.resolve(how); };
  typeNumber('spikePower', '190'); click('#admin-numbers-save');
  await new Promise(done => { setTimeout(done); });   // the page shows the end of the save after the answer
};
const typeNumber = (id: string, value: string): void => { const field = document.querySelector<HTMLInputElement>(`#an-${id}`)!; field.value = value; field.dispatchEvent(new Event('input', { bubbles: true })); };
const adminCase = (id: string, title: string, description: string, expectations: StateExpectation[]): LibraryCase => ({
  ...decl(id), title, group: 'Screens', description: `${description} ${NOTE}`, sources: id === 'admin-feedback' ? [...adminSources, src('admin-feedback.ts', 'mountAdminFeedback', '#admin-feedback')] : id === 'admin-playtest' ? [...adminSources, src('admin-playtest.ts', 'adminPlaytestFigures / mountAdminPlaytest', '#admin-playtest')] : id === 'admin-connections' ? [...adminSources, src('admin-connections.ts', 'adminConnectionFigures / mountAdminConnections', '#admin-connections')] : id === 'admin-bots' ? [...adminSources, src('admin-bots.ts', 'adminBots / adminBotsFigures / adminBotsChart', '#admin-bots')] : adminSources, owners: ['m-admin'], expectations,
  obligations: ['The server-side role check and aggregate query are not exercised; role loss is shown as the denied view.'],
  capabilities: 'Real admin factory with fixture aggregates; no network.', mount: fixture => mountAdminScreen(fixture, id === 'admin-bots' ? { admin: { stats: demoBotStats() } } : {}, id === 'admin-accounts' || id === 'admin-figures' ? 'accounts' : id === 'admin-tracking' || id === 'admin-bots' ? 'statistics' : id === 'admin-system' ? 'system' : id === 'admin-connections' ? 'connections' : id === 'admin-playtest' || id === 'admin-numbers' ? 'playtest' : id === 'admin-feedback' ? 'feedback' : 'home'),
});
const adminCases: LibraryCase[] = [
  {
    ...decl('admin-tile'), title: 'Admin · number tile', group: 'Controls', owners: ['admin-tile'], capabilities: 'Canonical tile renderer with controlled numbers, unavailable values and sizes.', presentation: 'atom',
    description: 'The canonical label, number and optional sub-line used by all four admin panels.',
    sources: [{ file: 'src/ui/components/admin-tile.ts', symbol: 'adminTile', selector: '.admin-tile' }],
    expectations: [
      { state: 'number', selector: '[data-tile="number"]', text: '123' },
      { state: 'zero', selector: '[data-tile="zero"]', text: '0' },
      { state: 'unavailable', selector: '[data-tile="unavailable"]', text: key('admin.unavailable') },
      { state: 'size', selector: '.admin-tile:has([data-tile="size"]) small', text: () => t('admin.bytes', { value: '1048576' }) },
      { state: 'word', selector: '[data-tile="word"][data-word]', text: key('admin.connections.active.own') },
    ],
    mount: async fixture => {
      const { adminTile } = await import('../../../src/ui/components/admin-tile');
      fixture.card.innerHTML = `<dl style="width:220px">${adminTile(t('admin.tracking.visitors'), '123', 'data-tile="number"')}${adminTile(t('admin.tracking.visitors'), '0', 'data-tile="zero"')}${adminTile(t('admin.tracking.visitors'), t('admin.unavailable'), 'data-tile="unavailable"')}${adminTile(t('admin.storage.databaseBytes'), '1 MiB', 'data-tile="size"', t('admin.bytes', { value: '1048576' }))}${adminTile(t('admin.connections.active'), t('admin.connections.active.own'), 'data-word data-tile="word"')}</dl>`;
    },
  },
  ...(['admin-home', 'admin-system'] as const).map(id => adminCase(id, id === 'admin-home' ? 'Admin · Home' : 'Admin · System', 'Beach board panel with the current figures and every request state.', [
    { state: 'ready', selector: id === 'admin-home' ? '.admin-home .admin-tile' : '[data-admin-group="storage"] .admin-tile', act: setAdmin({ allowed: true, status: 'ready', stats: demoStatsAdmin() }) },
    ...(['loading', 'error', 'denied'] as const).map(state => ({ state, selector: '#admin-status', text: key(`admin.${state}`), act: setAdmin({ allowed: state !== 'denied', status: state, stats: null }) })),
    { state: 'unavailable', selector: '#admin-figures', text: key('admin.unavailable'), act: setAdmin({ allowed: true, status: 'ready', stats: { ...demoStatsAdmin(), tracking: { coverage: 'unavailable' }, rooms: undefined } }) },
    ...(id === 'admin-system' ? [
      { state: 'rooms-chart', selector: '#admin-chart-rooms path.chart-line', act: setAdmin({ allowed: true, status: 'ready', stats: demoStatsAdmin() }) },
      { state: 'rooms-chart', selector: '#admin-rooms-switch:not([aria-pressed])', text: key('admin.chart.showTable') },
      { state: 'rooms-table', selector: '#admin-figures table caption', text: key('admin.rooms.caption'), act: () => click('#admin-rooms-switch') },
      { state: 'rooms-table', selector: '#admin-rooms-switch:not([aria-pressed])', text: key('admin.chart.showChart'), focused: true },
    ] : []),
  ])),
  adminCase('admin-accounts', 'Admin · last-online per account', 'Published names link to public profiles; hidden names have a mark, unpublished accounts keep UUIDs and timestamps; no email.', [
    { state: 'ready', selector: '#admin-account-list', text: '00000000-0000-4000-8000-000000000001', act: setAdmin({ allowed: true, accountsStatus: 'ready', accounts: demoAdminAccounts() }) },
    { state: 'ready', selector: '#admin-account-list', text: key('admin.accountList.unknown') },
    { state: 'ready', selector: '#admin-accounts-next:not([hidden]):enabled' },
    { state: 'linked-name', selector: '[data-account-row]:nth-child(1) a[href="#/p/AAAAAAAAAAAAAAAAAAAAAA"]', text: 'Ada <Beach>', act: setAdmin({ accounts: demoAdminAccounts() }) },
    { state: 'hidden-name', selector: '[data-account-row]:nth-child(2) [data-account-hidden]', text: key('admin.accountList.hidden'), act: setAdmin({ accounts: demoAdminAccounts() }) },
    { state: 'hidden-name', selector: '[data-account-row]:nth-child(2):not(:has(a))', text: 'Hidden Bea' },
    { state: 'no-name', selector: '[data-account-row]:nth-child(3):not(:has([data-account-name], a))', text: '00000000-0000-4000-8000-000000000003', act: setAdmin({ accounts: demoAdminAccounts() }) },
    { state: 'older-server', selector: '#admin-account-list:not(:has([data-account-name], a))', act: setAdmin({ accounts: { ...demoAdminAccounts(), accounts: demoAdminAccounts().accounts.map(({ accountId, lastOnlineAt }) => ({ accountId, lastOnlineAt })) } }) },
    { state: 'empty', selector: '#admin-accounts-status', text: key('admin.accountList.empty'), act: setAdmin({ accounts: { ...demoAdminAccounts(), accounts: [], nextCursor: null } }) },
    { state: 'last-page', selector: '#admin-accounts-next[hidden]', act: setAdmin({ accounts: { ...demoAdminAccounts(), nextCursor: null } }) },
    ...(['idle', 'loading', 'error'] as const).map(state => ({ state, selector: '#admin-accounts-status', text: key(`admin.accountList.${state}`), act: setAdmin({ accounts: null, accountsStatus: state }) })),
    { state: 'loading', selector: '#admin-account-list[aria-busy="true"]' },
    { state: 'denied', selector: '#admin-account-list:empty', act: setAdmin({ allowed: false, accounts: demoAdminAccounts() }) },
    { state: 'denied', selector: '#admin-accounts-next[hidden]' },
    { state: 'rate-limited', selector: '#admin-accounts-status', text: key('admin.accountList.rate-limited'), act: setAdmin({ allowed: true, accounts: null, accountsStatus: 'rate-limited' }) },
    { state: 'rate-limited', selector: '#admin-refresh:disabled' },
  ]),
  adminCase('admin-connections', 'Admin · connections and relay', 'The relay in use and why, the estimated amount of the month, the share over the relay and the failed connections by reason.', [
    { state: 'ready', selector: '[data-connections="month"] [data-estimate]', text: '86', act: setConnections() },
    { state: 'ready', selector: '[data-relay-state]:not(.ac-note)', text: key('admin.connections.state.cloudflare-ok') },
    { state: 'ready', selector: '[data-connections="outcomes"] [data-share]', text: '13' },
    { state: 'limit-reached', selector: '.ac-note[data-relay-state]', text: relayState('cloudflare-used-up'), act: setConnections({ relay: { cloudflare: 'used-up' }, month: FULL }) },
    { state: 'fault', selector: '.ac-note[data-relay-state]', text: relayState('cloudflare-failing'), act: setConnections({ relay: { cloudflare: 'failing' } }) },
    { state: 'no-key', selector: '.ac-note[data-relay-state]', text: relayState('cloudflare-no-key'), act: setConnections({ relay: { cloudflare: 'no-key' } }) },
    { state: 'starting', selector: '.ac-note[data-relay-state]', text: relayState('cloudflare-starting'), act: setConnections({ relay: { cloudflare: 'starting' } }) },
    { state: 'own-limit-reached', selector: '.ac-note[data-relay-state]', text: relayState('own-used-up'), act: setConnections({ relay: { active: 'own', cloudflare: 'used-up' }, month: FULL }) },
    { state: 'own-fault', selector: '.ac-note[data-relay-state]', text: relayState('own-failing'), act: setConnections({ relay: { active: 'own', cloudflare: 'failing' } }) },
    { state: 'own-no-key', selector: '.ac-note[data-relay-state]', text: relayState('own-no-key'), act: setConnections({ relay: { active: 'own', cloudflare: 'no-key' } }) },
    { state: 'own-starting', selector: '.ac-note[data-relay-state]', text: relayState('own-starting'), act: setConnections({ relay: { active: 'own', cloudflare: 'starting' } }) },
    { state: 'own-only', selector: '[data-relay-state]:not(.ac-note)', text: relayState('own'), act: setConnections({ relay: { active: 'own', cloudflare: null }, month: null }) },
    { state: 'own-only', selector: '[data-connections="month"]', text: key('admin.connections.monthNone'), absent: '#admin-connections [data-singles]' },
    { state: 'no-relay', selector: '.ac-note[data-relay-state]', text: relayState('none'), act: setConnections({ relay: { active: null, cloudflare: null }, month: null }) },
    { state: 'few-connections', selector: '[data-connections="outcomes"] .ac-note', text: () => t('admin.connections.unsure', { min: 100 }), act: setConnections({ outcomes: { opened: 24, relayed: 5, failures: [{ reason: 'timeout', count: 2 }] } }) },
    { state: 'small-amount', selector: '[data-connections="month"] [data-estimate]', text: '<', act: setConnections({ month: { ...FULL, bytes: 4e6 } }) },
    { state: 'empty', selector: '[data-connections="outcomes"]:not(:has(.admin-referrers))', text: key('admin.connections.noFailures'), act: setConnections({ month: { ...FULL, bytes: 0 }, outcomes: { opened: 0, relayed: 0, failures: [] } }) },
    { state: 'all-reasons', selector: '[data-connections="outcomes"] .admin-referrers > div:nth-child(14)', text: key('admin.connections.reason.handshake-error'), act: setConnections({ outcomes: { failures: CONNECT_FAILURE_REASONS.map((reason, i) => ({ reason, count: 14 - i })) } }) },
    { state: 'other-reason', selector: '[data-connections="outcomes"] .admin-referrers', text: key('admin.connections.reason.other'), act: setConnections({ outcomes: { failures: [{ reason: 'timeout', count: 5 }, { reason: 'from-a-newer-server', count: 2 }] } }) },
    { state: 'idle', selector: '#admin-connections-status', text: key('admin.idle'), act: setAdmin({ connections: null, connectionsStatus: 'idle' }) },
    { state: 'loading', selector: '#admin-connections-status', text: key('admin.connections.loading'), act: setAdmin({ connections: null, connectionsStatus: 'loading' }) },
    { state: 'loading', selector: '#admin-connections-body[aria-busy="true"]:empty' },
    { state: 'error', selector: '#admin-connections-status', text: key('admin.connections.error'), act: setAdmin({ connections: null, connectionsStatus: 'error' }) },
    { state: 'rate-limited', selector: '#admin-connections-status', text: key('admin.rate-limited'), act: setAdmin({ connections: null, connectionsStatus: 'rate-limited' }) },
    { state: 'rate-limited', selector: '#admin-refresh:disabled' },
    { state: 'denied', selector: '#admin-connections[hidden]', act: setAdmin({ allowed: false }) },
  ]),
  adminCase('admin-playtest', 'Admin · what players think of the playtest', 'Thumbs per move, the two choices, finished matches and the comments of players, which are always plain text.', [
    { state: 'ready', selector: '#admin-playtest-body [data-move="spike"] dd', act: () => { setAdmin({ allowed: true, playtest: demoAdminPlaytest(), playtestStatus: 'ready' })(); click('#admin-playtest-view [data-view="votes"]'); } },
    { state: 'ready', selector: '#admin-playtest-next:not([hidden])', text: key('admin.playtest.next') },
    { state: 'loading-more', selector: '#admin-playtest-next[aria-disabled="true"]', act: setAdmin({ playtestStatus: 'loading' }) },
    { state: 'last-page', selector: '#admin-playtest-next[hidden]', act: setAdmin({ playtest: { ...demoAdminPlaytest(), nextCursor: null }, playtestStatus: 'ready' }) },
    { state: 'filtered', selector: '#admin-playtest-controls [data-choice="touch"][aria-pressed="true"]', act: () => { click('#admin-playtest-controls [data-choice="touch"]'); } },
    { state: 'long-comments', selector: '.ap-comments li:nth-child(12)', act: setAdmin({ playtest: { ...demoAdminPlaytest(), comments: Array.from({ length: 12 }, (_, i) => ({ ...demoAdminPlaytest().comments[i % 3]!, comment: i % 2 ? 'x'.repeat(300) : 'The dive is good. '.repeat(16).trim() })) } }) },
    { state: 'no-comments', selector: '#admin-playtest-body:not(:has(li))', text: key('admin.playtest.noComments'), act: setAdmin({ playtest: { ...demoAdminPlaytest(), comments: [], nextCursor: null } }) },
    { state: 'empty', selector: '.ap-empty', text: key('admin.playtest.empty'), act: setAdmin({ playtest: { ...demoAdminPlaytest(), players: 0, moves: { crouch: { up: 0, down: 0 }, spike: { up: 0, down: 0 }, dive: { up: 0, down: 0 } }, matches: { bot: 0, online: 0 }, comments: [], nextCursor: null } }) },
    { state: 'votes-off', selector: '.ap-off', text: key('admin.playtest.off'), act: setAdmin({ playtest: { ...demoAdminPlaytest(), votesOn: false } }) },
    { state: 'idle', selector: '#admin-playtest-status', text: key('admin.idle'), act: setAdmin({ playtest: null, playtestStatus: 'idle' }) },
    { state: 'loading', selector: '#admin-playtest-status', text: key('admin.playtest.loading'), act: setAdmin({ playtest: null, playtestStatus: 'loading' }) },
    { state: 'error', selector: '#admin-playtest-status', text: key('admin.playtest.error'), act: setAdmin({ playtest: null, playtestStatus: 'error' }) },
    { state: 'rate-limited', selector: '#admin-playtest-status', text: key('admin.rate-limited'), act: setAdmin({ playtest: null, playtestStatus: 'rate-limited' }) },
    { state: 'denied', selector: '#admin-playtest[hidden]', act: setAdmin({ allowed: false }) },
    { state: 'sets', selector: '#admin-playtest-sets [data-set="2"][aria-pressed="true"]', text: () => t('admin.numbers.set', { set: 2 }), act: () => { setAdmin({ allowed: true, playtest: demoAdminPlaytest(), playtestStatus: 'ready', playtestNumbers: demoNumbers(true), playtestNumbersStatus: 'ready' })(); click('#admin-playtest-view [data-view="votes"]'); click('#admin-playtest-sets [data-set="2"]'); } },
    { state: 'sets', selector: '#admin-playtest-sets [data-set="0"]', text: key('admin.numbers.version1') },
  ]),
  adminCase('admin-feedback', 'Admin · feedback and bug reports', 'Ratings with their weekly average, the texts of players and their bug reports. Every text is plain text. A replay opens in the viewer.', [
    { state: 'ratings', selector: '#admin-feedback-body [data-rating="5"] b', text: () => '71', act: feedbackPage('ratings', {}) },
    { state: 'ratings', selector: '#admin-feedback-weeks svg' },
    { state: 'no-ratings', selector: '.ap-empty', text: key('admin.feedback.noRatings'), act: feedbackPage('ratings', { ratings: { ...demoAdminRatings(), counts: [0, 0, 0, 0, 0], weeks: [] } }) },
    { state: 'texts', selector: '#admin-feedback-body li:nth-child(3) .ap-text', text: () => '<b>Not bold</b> <img src=x onerror=alert(1)> https://example.com', act: feedbackPage('texts', { ratings: demoAdminRatings() }) },
    { state: 'texts', selector: '#admin-feedback-next:not([hidden])', text: key('admin.feedback.next') },
    { state: 'loading-more', selector: '#admin-feedback-next[aria-disabled="true"]', act: feedbackPage('texts', { textsStatus: 'loading' }) },
    { state: 'last-page', selector: '#admin-feedback-next[hidden]', act: feedbackPage('texts', { texts: { ...demoAdminFeedback(), nextCursor: null }, textsStatus: 'ready' }) },
    { state: 'no-texts', selector: '.ap-empty', text: key('admin.feedback.noTexts'), act: feedbackPage('texts', { texts: { ...demoAdminFeedback(), messages: [], nextCursor: null } }) },
    { state: 'long-texts', selector: '#admin-feedback-body li:nth-child(2)', act: feedbackPage('texts', { texts: { ...demoAdminFeedback(), messages: demoAdminFeedback().messages.map((m, i) => ({ ...m, text: i % 2 ? 'x'.repeat(1000) : 'The dive is good. '.repeat(55) })) } }) },
    { state: 'bugs', selector: '#admin-feedback-body [data-replay]', text: key('admin.feedback.watch'), act: feedbackPage('bugs', {}) },
    { state: 'bugs', selector: '#admin-feedback-body li:nth-child(3) .af-tech:last-child', text: key('admin.feedback.dropped') },
    { state: 'no-bugs', selector: '.ap-empty', text: key('admin.feedback.noBugs'), act: feedbackPage('bugs', { bugs: { ...demoAdminBugs(), messages: [] } }) },
    { state: 'replay-loading', selector: '[data-replay][aria-disabled="true"]', act: watchReplay(() => new Promise<never>(() => {})) },
    { state: 'replay-loading', selector: '[data-replay-status]', text: key('admin.feedback.replayLoading') },
    { state: 'replay-unplayable', selector: '[data-replay-status]:not(:empty)', text: () => t('admin.feedback.unplayable', { version: '0.39.0' }), act: watchReplay(async () => 'unplayable') },
    { state: 'replay-gone', selector: '[data-replay-status]:not(:empty)', text: key('admin.feedback.gone'), act: watchReplay(async () => 'gone') },
    { state: 'replay-failed', selector: '[data-replay-status]:not(:empty)', text: key('admin.feedback.replayFailed'), act: watchReplay(async () => 'failed') },
    { state: 'replay-rate-limited', selector: '[data-replay-status]:not(:empty)', text: key('admin.rate-limited'), act: watchReplay(async () => 'rate-limited') },
    { state: 'switched-off', selector: '#admin-feedback-off:not([hidden])', text: key('admin.feedback.off'), act: feedbackPage('bugs', { ratings: { ...demoAdminRatings(), on: false } }) },
    { state: 'idle', selector: '#admin-feedback-status', text: key('admin.idle'), act: feedbackPage('bugs', { ratings: demoAdminRatings(), bugs: null, bugsStatus: 'idle' }) },
    { state: 'loading', selector: '#admin-feedback-status', text: key('admin.feedback.loading'), act: feedbackPage('bugs', { bugsStatus: 'loading' }) },
    { state: 'error', selector: '#admin-feedback-status', text: key('admin.feedback.error'), act: feedbackPage('bugs', { bugsStatus: 'error' }) },
    { state: 'rate-limited', selector: '#admin-feedback-status', text: key('admin.rate-limited'), act: feedbackPage('bugs', { bugsStatus: 'rate-limited' }) },
    { state: 'denied', selector: '#admin-feedback[hidden]', act: setAdmin({ allowed: false }) },
  ]),
  adminCase('admin-numbers', 'Admin · numbers of the playtest moves', 'Every number as a slider and a field. A value out of range stays in its field with a message and stops the trial match.', [
    { state: 'ready', selector: '[data-number="spikePower"] .an-foot span', text: () => t('admin.numbers.standardIs', { value: '160' }), act: () => { numbersPage(false); } },
    { state: 'ready', selector: '#admin-numbers-save[aria-disabled="true"]' },
    { state: 'ready', selector: '#admin-numbers-discard[hidden]' },
    { state: 'changed', selector: '[data-number="spikePower"].new .an-new', text: key('admin.numbers.new'), act: () => { typeNumber('spikePower', '180'); typeNumber('diveTicks', (0.5).toLocaleString(getLang())); } },
    { state: 'changed', selector: '#admin-numbers-status', text: () => t('admin.numbers.changed', { count: 2 }) },
    { state: 'out-of-range', selector: '[data-number="spikePower"].bad .an-foot span', text: () => t('admin.numbers.range', { min: '100', max: '200\u00a0%' }), act: () => { typeNumber('spikePower', '250'); } },
    { state: 'out-of-range', selector: '#admin-numbers-try[aria-disabled="true"]' },
    { state: 'one-to-standard', selector: '[data-number="spikePower"]:not(.new) .an-reset[hidden]', act: () => { click('[data-number="spikePower"] .an-reset'); } },
    { state: 'discarded', selector: '#admin-numbers-status', text: key('admin.numbers.none'), act: () => { click('#admin-numbers-discard'); } },
    { state: 'save-failed', selector: '#admin-numbers-status.bad', text: key('admin.numbers.failed'), act: saveEnds('failed') },
    { state: 'save-failed', selector: '#an-spikePower', value: '190' },
    { state: 'save-conflict', selector: '#admin-numbers-status.bad', text: key('admin.numbers.conflict'), act: saveEnds('conflict') },
    { state: 'save-limited', selector: '#admin-numbers-status.bad', text: key('admin.numbers.limited'), act: saveEnds('rate-limited') },
    { state: 'saved', selector: '#admin-numbers-status:not(.bad)', text: () => t('admin.numbers.saved', { set: 3 }), act: saveEnds('saved') },
    { state: 'saved', selector: '#admin-numbers-history [data-set="3"] .an-new', text: key('admin.numbers.active') },
    { state: 'load-set', selector: '#admin-numbers-history [data-set="2"] [data-load]', text: key('admin.numbers.load'), act: () => { numbersPage(true); click('#admin-numbers-history [data-set="2"] [data-load]'); } },
    { state: 'load-set', selector: '#an-diveLength', value: '60' },
    { state: 'all-to-standard', selector: '#admin-numbers-all[hidden]', act: () => { numbersPage(true); click('#admin-numbers-all'); } },
    { state: 'trial-refused', selector: '#admin-numbers-status.bad', text: key('admin.numbers.busy'), act: async () => {
      numbersPage(false);
      Object.assign(cur().ctx, { playtest: { trial: { start: () => Promise.resolve('busy'), leave() {}, watch() {} } } });
      click('#admin-numbers-try'); await new Promise(done => { setTimeout(done); });
    } },
    { state: 'loading', selector: '#admin-numbers-status', text: key('admin.numbers.loading'), act: () => { click('#admin-numbers-discard'); setAdmin({ playtestNumbers: null, playtestNumbersStatus: 'loading' })(); } },
    { state: 'not-loaded', selector: '#admin-numbers-status', text: key('admin.numbers.error'), act: setAdmin({ playtestNumbersStatus: 'error' }) },
    { state: 'rate-limited', selector: '#admin-numbers-status', text: key('admin.rate-limited'), act: setAdmin({ playtestNumbersStatus: 'rate-limited' }) },
  ]),
  { ...decl('trial-bar'), title: 'Admin · bar over a trial match', group: 'Screens', owners: ['trial-bar'], description: `Which numbers play, the restart with the other ones, and the way back to the page. ${NOTE}`,
    sources: [src('trial-bar.ts', 'mountTrialBar', '#trial-bar')], capabilities: 'Real bar with a fixture port; no match.',
    async mount(fixture) {
      const { mountTrialBar } = await import('../../../src/ui/screens/trial-bar'), { MOVES_STANDARD } = await import('../../../src/config/moves');
      let show: (trial: TrialNumbers | null) => void = () => {};
      mountTrialBar({ start: next => { fixture.emit({ name: 'trial.start', value: next.plays }); show(next); return Promise.resolve('started'); }, leave: () => { fixture.emit({ name: 'trial.leave' }); }, watch: fn => { show = fn; } });
      show({ typed: { ...MOVES_STANDARD, spikePower: 1.8 }, now: MOVES_STANDARD, plays: 'typed' });
    },
    expectations: [
      { state: 'new-numbers', selector: '#trial-bar-name', text: key('admin.trial.typed') },
      { state: 'current-numbers', selector: '#trial-bar-name', text: key('admin.trial.now'), act: async () => { click('#trial-bar-swap'); await Promise.resolve(); } },
    ] },
  adminCase('admin-status', 'Admin · every AdminView status', 'idle, loading (busy figures), ready, error, denied (role loss) and rate-limited (429: Refresh off until Retry-After).', [
    { state: 'idle', selector: '#admin-status', text: key('admin.idle'), act: setAdmin({ allowed: true, status: 'idle', stats: null }) },
    { state: 'loading', selector: '#admin-figures[aria-busy="true"]', act: setAdmin({ allowed: true, status: 'loading' }) },
    { state: 'loading', selector: '#admin-refresh:disabled' },
    { state: 'ready', selector: '#admin-status:empty', act: setAdmin({ allowed: true, status: 'ready', stats: demoStatsAdmin() }) },
    { state: 'error', selector: '#admin-status', text: key('admin.error'), act: setAdmin({ allowed: true, status: 'error' }) },
    { state: 'denied', selector: '#admin-status', text: key('admin.denied'), act: setAdmin({ allowed: false }) },
    { state: 'rate-limited', selector: '#admin-status', text: key('admin.rate-limited'), act: setAdmin({ allowed: true, status: 'rate-limited', stats: null }) },
    { state: 'rate-limited', selector: '#admin-refresh:disabled' },
  ]),
  adminCase('admin-figures', 'Admin · aggregates', 'Accounts, devices, storage and rooms sections; an unknown storage value renders as unavailable.', [
    { state: 'accounts', selector: '#admin-figures [data-admin-group="accounts"] h3', text: key('admin.accounts') },
    { state: 'devices', selector: '#admin-figures [data-admin-group="devices"] h3', text: key('admin.devices') },
    { state: 'storage', selector: '#admin-figures [data-admin-group="storage"] h3', text: key('admin.storage'), act: () => click('#admin-tab-system') },
    { state: 'rooms', selector: '#admin-figures section:last-child h3', text: key('admin.rooms'), act: () => click('#admin-tab-system') },
    { state: 'unavailable-value', selector: '#admin-figures [data-admin-group="storage"] div:first-child dd', text: key('admin.unavailable'), act: () => click('#admin-tab-system') },
    { state: 'growth', selector: '#admin-chart-growth path.chart-line', act: () => click('#admin-tab-accounts') },
    { state: 'growth', selector: '#admin-chart-growth .chart-legend', text: key('admin.chart.newGuests') },
  ]),
  adminCase('admin-bots', 'Admin · verified bot match balance', 'Production Statistics table and win-rate chart for verified signed-in bot matches; rates from fewer matches than the minimum are marked as a small sample (cell tint and text, chart ring); a chart-only level filter.', [
    { state: 'data', selector: '#admin-bots [data-bots-cell="classic-0"]', text: '40', act: setAdmin({ stats: demoBotStats() }) },
    { state: 'data', selector: '#admin-bots [data-bots-cell="classic-0"]', text: '50' },
    { state: 'data', selector: '#admin-bots', text: key('admin.bots.source') },
    { state: 'data', selector: '#admin-bots', text: () => t('admin.bots.minimum', { n: 10 }) },
    { state: 'data', selector: '#admin-bots-chart path.chart-line' },
    { state: 'data', selector: '#admin-bots-chart .sr-only table', text: key('admin.bots.name.smasher') },
    { state: 'data', selector: '#admin-bots td.admin-bots-small[data-bots-cell="wall-1"]', text: () => t('admin.bots.small', { value: '33 %' }) },
    { state: 'data', selector: '#admin-bots td:not(.admin-bots-small)[data-bots-cell="classic-0"]', text: '50 %' },
    { state: 'sparse', selector: '#admin-bots [data-bots-cell="wall-1"]', text: '3', act: () => {
      const stats = demoBotStats();
      stats.bots!.days = stats.bots!.days.filter(row => row.personality === 'wall');
      setAdmin({ stats })();
    } },
    { state: 'sparse', selector: '#admin-bots td.admin-bots-small[data-bots-cell="wall-1"]', text: () => t('admin.bots.small', { value: '33 %' }) },
    { state: 'sparse', selector: '#admin-bots-chart .sr-only table', text: () => t('admin.bots.small', { value: '33 %' }) },
    { state: 'sparse', selector: '#admin-bots-chart circle.chart-mark' },
    { state: 'none', selector: '#admin-bots', text: key('admin.bots.none'), absent: '#admin-bots table', act: () => {
      const stats = demoBotStats(); stats.bots!.days = []; setAdmin({ stats })();
    } },
    { state: 'unavailable', selector: '#admin-bots', text: key('admin.unavailable'), absent: '#admin-bots table', act: setAdmin({ stats: demoStatsAdmin() }) },
    { state: 'period-30', selector: '#admin-bots table caption', text: () => t('admin.bots.caption', { days: 30 }), act: () => {
      setAdmin({ stats: demoBotStats() })(); click('#admin-period-30');
    } },
    { state: 'period-30', selector: '#admin-bots [data-bots-cell="classic-0"]', text: '67' },
    { state: 'level-filter', selector: '#admin-bots-level-2[aria-pressed="true"]', focused: true, act: () => {
      setAdmin({ stats: demoBotStats() })(); click('#admin-period-7'); click('#admin-bots-level-2');
    } },
    { state: 'level-filter', selector: '#admin-bots [data-bots-cell="classic-0"]', text: '40' },
    { state: 'level-filter', selector: '#admin-bots-chart .sr-only table', text: key('admin.bots.name.smasher') },
  ]),
  adminCase('admin-tracking', 'Admin · visit and match activity', 'Persisted live visits, rolling windows, zero counts and unavailable tracking.', [
    { state: 'recorded', selector: '#admin-tracking [data-live-visitors]', text: '4', act: setAdmin({ allowed: true, status: 'ready', stats: demoStatsAdmin() }) },
    { state: 'recorded', selector: '#admin-tracking [data-period="7"] > h4:first-child', text: () => t('admin.tracking.period', { days: 7 }) },
    { state: 'period-30', selector: '#admin-tracking [data-period="30"] > h4:first-child', text: () => t('admin.tracking.period', { days: 30 }), act: () => click('#admin-period-30') },
    { state: 'zero', selector: '#admin-tracking [data-live-visitors]', text: '0', act: () => {
      const stats = demoStatsAdmin();
      if (stats.tracking?.coverage === 'recorded') {
        const matches = { solo: 0, '2p': 0, bots: 0, tournament: 0, online: 0 };
        stats.tracking.live = { windowSeconds: 60, visitors: 0, matches: { ...matches, total: 0 } };
        stats.tracking.periods = stats.tracking.periods.map(p => ({ ...p, visits: 0, directVisits: 0, registrations: 0, referrers: [], matches: { ...matches } }));
        if (stats.tracking.daily) stats.tracking.daily.days = stats.tracking.daily.days.map(d => ({ ...d, visits: 0, directVisits: 0, registrations: 0, matches: { ...matches } }));
      }
      setAdmin({ stats })();
    } },
    { state: 'zero', selector: '#admin-tracking [data-live-matches]', text: '0' },
    { state: 'zero', selector: '#admin-tracking', text: key('admin.tracking.none') },
    { state: 'unavailable', selector: '#admin-tracking', text: key('admin.unavailable'), absent: '[data-live-visitors]', act: setAdmin({ stats: { ...demoStatsAdmin(), tracking: { coverage: 'unavailable' } } }) },
    ...(['loading', 'error', 'denied'] as const).map(state => ({ state, selector: '#admin-status', text: key(`admin.${state}`), act: setAdmin({ allowed: state !== 'denied', status: state, stats: null }) })),
    { state: 'older-server', selector: '#admin-tracking', text: key('admin.unavailable'), absent: '[data-live-visitors]', act: () => { const stats = demoStatsAdmin(); delete stats.tracking; setAdmin({ stats })(); } },
    { state: 'charts', selector: '#admin-chart-visits path.chart-line', act: () => { setAdmin({ allowed: true, status: 'ready', stats: demoStatsAdmin() })(); click('#admin-period-30'); } },
    { state: 'charts', selector: '#admin-chart-matches [data-chart-toggle="solo"][aria-pressed="false"]' },
    { state: 'charts', selector: '#admin-chart-registrations .sr-only table', text: key('admin.chart.noData') },
    { state: 'charts', selector: '#admin-chart-match-types .chart-slice' },
    { state: 'charts', selector: '#admin-chart-match-types .sr-only table', text: key('admin.tracking.solo') },
    { state: 'charts', selector: '#admin-chart-visit-types .sr-only table', text: key('admin.chart.referred') },
    { state: 'mode-line', selector: '#admin-chart-matches [data-chart-toggle="solo"][aria-pressed="true"]', focused: true, act: () => click('#admin-chart-matches [data-chart-toggle="solo"]') },
    { state: 'mode-line', selector: '#admin-chart-matches .sr-only table thead', text: key('admin.tracking.solo') },
  ]),
];

const accountAdmin: LibraryCase[] = [...accountCases, ...adminCases];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = accountAdmin;
