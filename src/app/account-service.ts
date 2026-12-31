import type { Lang } from '../i18n/registry';
import { ROUTES, normalizeLoginCode } from '@wobble/shared/protocol';
import type { AccountSession, AccountView, AccountActions, AccountSaveReply, SignOutOthersView } from '../ui/contracts/account';
import type { AccountReply, AccountRequestsFor } from './account-request';

/** Capture once, before any request. The secret stays in memory until an explicit confirmation. */
export function takeAccountLinks(page: Pick<Location, 'href'>, history: Pick<History, 'replaceState'> & Partial<Pick<History, 'state'>>): { login: string | null; deletion: string | null; hint: string | null } {
  const url = new URL(page.href), hash = new URLSearchParams(url.hash.slice(1));
  const login = hash.get('account-token') || null, deletion = hash.get('account-delete-token') || null, hint = hash.get('account-hint') || null;
  if (hash.has('account-token') || hash.has('account-delete-token')) {
    hash.delete('account-token'); hash.delete('account-delete-token'); hash.delete('account-hint'); url.hash = hash.toString();
    history.replaceState(history.state ?? null, '', `${url.pathname}${url.search}${url.hash}`);
  }
  return { login, deletion, hint };
}
/** Public replay links are consumed tokens, independent of screen routes and account grants. */
export function takeReplayLink(page: Pick<Location, 'href'>, history: Pick<History, 'replaceState'> & Partial<Pick<History, 'state'>>): string | null {
  const link = splitReplayLink(page.href);
  if (!link) return null;
  history.replaceState(history.state ?? null, '', link.address);
  return link.token;
}
/** A public replay token and the address without it (path, query, fragment), or null when the address carries none. */
export function splitReplayLink(href: string): { token: string; address: string } | null {
  const url = new URL(href), hash = new URLSearchParams(url.hash.slice(1));
  if (!hash.has('replay')) return null;
  const token = hash.get('replay')!;
  hash.delete('replay'); url.hash = hash.toString();
  return { token, address: `${url.pathname}${url.search}${url.hash}` };
}

/** True when a save reply says the server owns the economy: the save choice then says guest gold and items are not imported. */
export function guestImportNoteOf(reply: unknown): boolean {
  return typeof reply === 'object' && reply !== null && (reply as AccountSaveReply).economy === 'live';
}

/** Account cookies must stay on the page's origin, including when configuration contains a full URL. */
export function accountApiOrigin(config: string | undefined, pageOrigin: string): string | null {
  if (!config?.trim()) return null;
  try {
    const url = new URL(config, pageOrigin);
    return url.origin === pageOrigin && !url.search && !url.hash && !url.username && !url.password
      ? url.pathname.replace(/\/$/, '') : null;
  } catch { return null; }
}

interface AccountDeps {
  /** The account adapter, bound here to this service's own session; null without an account API. */
  requests: AccountRequestsFor | null;
  /** Read at send time for the sign-in and deletion mails; callers without a language getter retain the legacy payload. */
  language?(): Lang;
  token?: string | null;
  deletionToken?: string | null;
  deviceToken?(): string | null;
  beforeDelete?(): Promise<boolean>;
  onCloudDeleted?(deviceToken: string | null): Promise<boolean | void>;
  wasSignedOut?(): boolean;
  /** Refuse explicit logout before revoking the server session; server-ended sessions still notify onSignedOut. */
  canSignOut?(): boolean;
  onSignedOut?(): Promise<void>;
  /** The server ended the session on request (sign-out) or the account (deletion): what this device holds for it goes (#3210). Not awaited. */
  accountEnded?(): void;
  /** Sends pending account changes before an explicit logout; null when none stay behind, else a mark of what stays. */
  unsentChange?(): Promise<number | null>;
  /** A successful first activation, consumed from a sign-in reply only; no identity data reaches this callback. */
  onRegistered?(): void;
  changed(): void;
}
/**
 * The last request that settled who plays (#2520): a session read, or a sign-in, sign-out or deletion that ended with a known
 * session. `failed`: a session read got no answer (429, 503, network or deadline), with the 429's Retry-After. `count` grows
 * with each such request. Sign-in steps that leave the session open (mail sent, wrong code) change nothing here.
 */
export interface SessionRead { readonly failed: boolean; readonly count: number; readonly retryAfterMs?: number }
export interface AccountService extends AccountActions {
  readonly view: AccountView;
  sessionRead(): SessionRead;
  /** Tells the server this signed-in page is in use. No effect without a session; a failure changes nothing (no status, no sign-out). */
  heartbeat(): Promise<void>;
  /** Called by URL intake only; receiving a link never confirms it. */
  receiveToken(token: string, account?: string | null): void;
  discardToken(): void;
  receiveDeletionToken(token: string): void;
  requestDeletion(): Promise<void>;
  confirmDeletion(): Promise<void>;
  dismissDeletion(): void;
  requestSignOutOthers(): Promise<void>;
  confirmSignOutOthers(code: string): Promise<void>;
  dismissSignOutOthers(): void;
}

/** The JSON body of a reply, null when there is none or it is not JSON. */
const bodyOf = (res: AccountReply): unknown => res.kind === 'signed-out' ? null : res.body ?? null;
/** The HTTP status of a reply; 0 when nothing came back (network, deadline) or nothing was sent. */
const statusOf = (res: AccountReply): number => res.kind === 'signed-out' ? 0 : res.status;

const ACCOUNT_ROUTE = { refresh: ROUTES.accountSession, login: ROUTES.accountLogin, confirm: ROUTES.accountConfirm, logout: ROUTES.accountLogout, 'delete-link': ROUTES.accountDeleteLink, delete: ROUTES.accountDelete } as const;

const NO_ATTEMPT: SignOutOthersView = { stage: 'idle', problem: null };

function sessionOf(value: unknown, onRegistered?: () => void): AccountSession {
  if (!ROUTES.accountSession.res(value)) throw new Error('bad reply');
  if (value.firstActivation === true) {
    try { onRegistered?.(); } catch { /* Telemetry never fails a sign-in. */ }
  }
  return { accountId: value.accountId, isAdmin: value.isAdmin, email: typeof value.email === 'string' && value.email ? value.email : undefined, csrfToken: value.csrfToken, previousVisit: value.previousVisit, tag: value.tag };
}

/** Identity only: this service has no repository or device-token dependency. */
export function createAccountService(d: AccountDeps): AccountService {
  // Bound to this service's own session: the CSRF token of the session it holds, the device secret of the cloud.
  const api = d.requests?.({ identity: () => session, deviceToken: () => d.deviceToken?.() ?? null }) ?? null;
  let token = d.deletionToken ? null : d.token ?? null, pendingAccount: string | undefined, deletionToken = d.deletionToken ?? null;
  let deletionStatus: NonNullable<AccountView['deletionStatus']> = 'idle';
  let session: AccountSession | null = null;
  let status: AccountView['status'] = api === null ? 'unavailable' : d.wasSignedOut?.() ? 'signed-out' : 'idle';
  let busy = false, retryAfterMs: number | undefined, mailTo: string | undefined;
  /** The open "sign out other devices" attempt. The server binds its code to the session that asked, so it ends with that session. */
  let others: { session: string; state: SignOutOthersView } | null = null;
  const othersOf = (): SignOutOthersView => session && others?.session === session.csrfToken ? others.state : NO_ATTEMPT;
  /** A sign-in mail is out and its code can still be typed. */
  const mailOpen = (): boolean => !session && (status === 'sent' || status === 'wrong-code');
  let read: SessionRead = { failed: false, count: 0 };
  /** `true`: a session read got no answer; `false`: the session is known; `null`: the request settled nothing about it. */
  const settleRead = (failed: boolean | null): void => { if (failed !== null) read = { failed, count: read.count + 1, ...(failed && retryAfterMs !== undefined ? { retryAfterMs } : {}) }; };
  let active: Promise<void> | null = null;
  const view: AccountView = {
    get enabled() { return api !== null; }, get session() { return session; },
    get pendingDeletion() { return !!deletionToken; }, get deletionStatus() { return deletionStatus; },
    get signOutOthers() { return othersOf(); },
    get pendingConfirmation() { return !!token; }, get pendingAccount() { return token ? pendingAccount : undefined; }, get status() { return status; }, get busy() { return busy; },
    get retryAfterMs() { return retryAfterMs; }, get mailTo() { return mailOpen() ? mailTo : undefined; },
  };
  /** The unsent change the player was warned about: a second logout with the same one goes through. */
  let warned: number | null = null;
  async function run(kind: 'refresh' | 'login' | 'confirm' | 'logout' | 'delete-link' | 'delete', email?: string): Promise<void> {
    if (busy || api === null || (kind === 'confirm' && !token) || ((kind === 'logout' || kind === 'delete-link' || kind === 'delete') && !session) || (kind === 'delete' && !deletionToken)) return;
    if (kind === 'login') { deletionToken = null; deletionStatus = 'idle'; }
    const confirmingToken = token, deletingToken = deletionToken;
    const wasSignedIn = !!session || status === 'signed-out' || !!d.wasSignedOut?.();
    const deleting = kind === 'delete-link' || kind === 'delete';
    const reads = kind === 'refresh';
    let outcome: boolean | null = null;
    busy = true; retryAfterMs = undefined; if (deleting) deletionStatus = 'idle'; else if (kind !== 'refresh' || (status !== 'invalid-link' && status !== 'wrong-browser' && status !== 'signed-out' && !mailOpen())) status = 'idle'; d.changed();
    try {
      if (kind === 'logout' && d.canSignOut?.() === false) { status = 'save-choice-pending'; return; }
      if (kind === 'logout') {
        const left = await d.unsentChange?.() ?? null;
        if (left !== null && left !== warned) { warned = left; status = 'unsent-changes'; return; }
      }
      if (kind === 'delete' && !(await d.beforeDelete?.())) throw new Error('cloud pause not durable');
      const device = d.deviceToken?.();
      // The session's CSRF token goes with logout and deletion; the device secret with a refresh that confirms no link, and
      // with deletion, when one is held. Sign-in requests have no session yet. Bounds headers and response parsing; a failed
      // logout never pretends the cookie was revoked.
      const route = ACCOUNT_ROUTE[kind];
      const reply = await api.send(route, {
        auth: { session: kind === 'logout' || deleting ? 'required' : 'none', device: (kind === 'refresh' && !token) || deleting ? 'if-held' : 'none' },
        ...(kind === 'confirm' ? { headers: { 'X-Wobble-Confirm': '1' } } : {}),
        ...(kind === 'login' ? { body: { email, lang: d.language?.() } } : kind === 'confirm' ? { body: { token: confirmingToken } } : kind === 'delete' ? { body: { token: deletingToken, confirm: true } } : kind === 'delete-link' ? { body: { lang: d.language?.() } } : {}),
        errorBody: kind === 'confirm' || kind === 'login',
      });
      const res = { status: statusOf(reply), ok: reply.kind === 'ok' };
      const data: unknown = (res.ok || (res.status === 401 && kind === 'confirm')) && (kind === 'refresh' || kind === 'confirm' || kind === 'login' || kind === 'delete-link') ? bodyOf(reply) : null;
      if (res.status === 410) {
        const applied = await d.onCloudDeleted?.(device ?? null);
        if (applied !== false) { session = null; status = 'cloud-deleted'; d.accountEnded?.(); } else status = 'error';
        // Applied or not, a 410 is the server's answer: asking again gets 410 again.
        outcome = false;
        if (deleting) deletionStatus = 'error';
      }
      else if (res.status === 401 && kind === 'confirm') {
        // The grant was rejected, not the existing cookie. A newer link may have arrived meanwhile.
        // `wrong-browser`: the link is valid but was requested in another browser; a retry here cannot help.
        if (token === confirmingToken) { token = null; status = (data as { error?: unknown } | null)?.error === 'wrong-browser' ? 'wrong-browser' : 'invalid-link'; }
      }
      else if (res.status === 401) {
        session = null; outcome = false;
        const signedOut = kind === 'refresh' || kind === 'logout';
        if (signedOut) await d.onSignedOut?.();
        if (deleting) deletionStatus = 'error';
        else if (status !== 'invalid-link' && status !== 'wrong-browser' && !mailOpen()) status = signedOut ? (kind === 'logout' || wasSignedIn || d.wasSignedOut?.() ? 'signed-out' : 'idle') : 'error';
      }
      else if (res.status === 429) {
        if (deleting) deletionStatus = 'rate-limited'; else status = 'rate-limited';
        if (reply.kind === 'failed' || reply.kind === 'unauthorized') retryAfterMs = reply.retryAfterMs ?? undefined;
        if (reads) outcome = true;
      }
      else if (kind === 'login' && res.status === 400 && (bodyOf(reply) as { error?: unknown } | null)?.error === 'email') status = 'email';
      else if (res.status === 503) { if (deleting) deletionStatus = 'unavailable'; else status = 'unavailable'; if (reads) outcome = true; }
      else if (!res.ok) throw new Error('request failed');
      else if (kind === 'delete') { if (res.status !== 204) throw new Error('bad reply'); session = null; token = null; deletionToken = null; deletionStatus = 'deleted'; outcome = false; d.accountEnded?.(); }
      else if (kind === 'logout') { if (res.status !== 204) throw new Error('bad reply'); session = null; status = 'signed-out'; outcome = false; d.accountEnded?.(); await d.onSignedOut?.(); }
      else if (kind === 'login' || kind === 'delete-link') {
        if (res.status !== 202 || !(kind === 'login' ? ROUTES.accountLogin : ROUTES.accountDeleteLink).res(data)) throw new Error('bad reply');
        if (deleting) deletionStatus = 'sent'; else { status = 'sent'; mailTo = email; }
      } else { session = sessionOf(data, kind === 'confirm' ? d.onRegistered : undefined); outcome = false; if ((status !== 'invalid-link' && status !== 'wrong-browser') || kind === 'confirm') status = 'idle'; if (kind === 'confirm') { if (token === confirmingToken) token = null; deletionToken = null; deletionStatus = 'idle'; } }
    } catch { if (deleting) deletionStatus = 'error'; else status = 'error'; if (reads && outcome === null) outcome = true; }
    finally { settleRead(outcome); busy = false; d.changed(); }
  }
  async function heartbeat(): Promise<void> {
    if (api === null || !session) return;
    // A failure changes nothing: the next beat tries again; an expired session shows up at the next refresh.
    await api.send(ROUTES.accountHeartbeat, { auth: { session: 'required', device: 'none' } });
  }
  /** The code path of a sign-in: the browser that asked for the mail sends the 6 digits; the server checks them against its binding cookie. */
  async function submitCode(raw: string): Promise<void> {
    if (busy || api === null) return;
    const code = normalizeLoginCode(raw);
    // Not six digits: no request, the same message as a wrong code.
    if (code === null) { status = 'wrong-code'; d.changed(); return; }
    busy = true; retryAfterMs = undefined; d.changed();
    try {
      const reply = await api.send(ROUTES.accountLoginCode, { auth: { session: 'none', device: 'none' }, body: { code }, errorBody: true });
      const data = bodyOf(reply), res = { status: statusOf(reply), ok: reply.kind === 'ok' };
      const error = (data as { error?: unknown } | null)?.error;
      if (res.ok) { session = sessionOf(data, d.onRegistered); token = null; deletionToken = null; deletionStatus = 'idle'; status = 'idle'; settleRead(false); }
      else if (res.status === 429) {
        status = error === 'too-many-attempts' ? 'code-locked' : 'rate-limited';
        if (reply.kind === 'failed' || reply.kind === 'unauthorized') retryAfterMs = reply.retryAfterMs ?? undefined;
      }
      else if (res.status === 401) status = error === 'expired' ? 'code-expired' : 'wrong-code';
      else if (res.status === 400) status = 'wrong-code';
      else if (res.status === 503) status = 'unavailable';
      else status = 'error';
    } catch { status = 'error'; }
    finally { busy = false; d.changed(); }
  }
  /** One step of "sign out other devices": the request for a code, or with `raw` its confirmation. */
  async function signOutOthers(raw?: string): Promise<void> {
    if (busy || api === null || !session) return;
    const own = session.csrfToken, confirming = raw !== undefined, code = confirming ? normalizeLoginCode(raw) : null;
    const lost = othersOf().unsettled;
    // A later refusal says nothing about a confirmation that got no answer: only one that goes through settles it.
    const settle = (stage: SignOutOthersView['stage'], problem: SignOutOthersView['problem'] = null): void => {
      const unsettled = stage !== 'done' && (lost || problem === 'unknown');
      others = { session: own, state: unsettled ? { stage, problem: problem === 'failed' ? 'unknown' : problem, unsettled } : { stage, problem } };
    };
    // Not six digits: no request, the same message as a wrong code.
    if (confirming && code === null) { settle('code', 'wrong-code'); d.changed(); return; }
    busy = true; retryAfterMs = undefined; d.changed();
    const auth = { session: 'required', device: 'none' } as const;
    const reply = confirming
      ? await api.send(ROUTES.accountLogoutOthers, { auth, body: { code, confirm: true }, errorBody: true })
      : await api.send(ROUTES.accountLogoutOthersCode, { auth, body: { lang: d.language?.() }, errorBody: true });
    const res = statusOf(reply), error = (bodyOf(reply) as { error?: unknown } | null)?.error;
    const stay = confirming ? 'code' : 'idle';
    if (reply.kind === 'ok') {
      if (confirming) settle('done');
      else if (ROUTES.accountLogoutOthersCode.res(reply.body)) settle('code');
      else settle('idle', 'failed');
    }
    else if (error === 'wrong-code') settle('code', 'wrong-code');
    else if (error === 'code-expired') settle('idle', 'code-expired');
    else if (error === 'too-many-attempts') settle('idle', 'code-locked');
    else if (res === 429) settle(stay, 'rate-limited');
    // No answer or a server error to a confirmation: the sessions may have ended. The same code again settles it.
    else settle(stay, confirming && (res === 0 || res >= 500) ? 'unknown' : 'failed');
    busy = false; d.changed();
    // The session itself was refused. Read it instead of dropping it: another tab may have signed in again with a newer one.
    if (res === 401 || res === 410 || error === 'csrf') await launch('refresh');
  }
  function dismissSignOutOthers(): void {
    if (busy || !others) return;
    others = othersOf().unsettled ? { ...others, state: { ...NO_ATTEMPT, unsettled: true } } : null; d.changed();
  }
  function launch(kind: 'refresh' | 'login' | 'confirm' | 'logout' | 'delete-link' | 'delete', email?: string): Promise<void> {
    if (busy) return Promise.resolve();
    const task = run(kind, email); active = task;
    void task.finally(() => { if (active === task) active = null; });
    return task;
  }
  /** Drops a failed request's status so the box can close; the final stage (token present) and a request in flight keep theirs. */
  function dismissDeletion(): void {
    if (busy || deletionToken || (deletionStatus !== 'error' && deletionStatus !== 'unavailable' && deletionStatus !== 'rate-limited')) return;
    deletionStatus = 'idle'; d.changed();
  }
  return { view, sessionRead: () => read, heartbeat, dismissDeletion, requestSignOutOthers: () => signOutOthers(), confirmSignOutOthers: raw => signOutOthers(raw), dismissSignOutOthers, requestDeletion: () => launch('delete-link'), confirmDeletion: () => launch('delete'), receiveDeletionToken(next) { if (!next || api === null) return; deletionToken = next; token = null; deletionStatus = 'idle'; d.changed(); }, discardToken() { token = null; deletionToken = null; d.changed(); }, receiveToken(next, account) {
    if (!next || api === null) return;
    pendingAccount = account || undefined; token = next; deletionToken = null; deletionStatus = 'idle'; status = 'idle'; d.changed();
  }, refresh: () => active ?? launch('refresh'), requestLink: async email => busy ? false : launch('login', email.trim()), confirm: () => launch('confirm'), submitCode, logout: () => launch('logout') };
}
