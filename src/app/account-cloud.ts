import { ROUTES, knownQuery, type AccountCollection, type AccountSave, type AccountSaveCandidates } from '../../packages/shared/src/protocol';
import { AccountRepository, collectionsEqual } from '../storage/account-repository';
import type { LocalCapture } from '../storage/account-repository';
import { normalizeCollection } from '../storage/account-protocol';
import type { KeyValueStore } from '../storage/kv-repository';
import { KEYS } from '../storage/keys';
import type { Cloud } from './cloud';
import type { AccountSaveView, AccountSaveCandidate, AccountSaveSnapshot, AccountSaveActions } from '../ui/contracts/account';
import { requestDeadline } from './request-deadline';

interface Identity { accountId: string; csrfToken: string }
type Version = AccountSave;
type Candidates = AccountSaveCandidates;
interface Deps {
  guest: Cloud; kv: KeyValueStore; exclusive<T>(fn: () => Promise<T>): Promise<T>; genId(): string;
  origin: string; fetch: typeof fetch; schedule(ms: number, fn: () => void): void;
  canApplyIncoming(): boolean;
  /** True while the tab is in the background. Absent: never hidden (tests, non-browser hosts). */
  hidden?(): boolean;
  /** False while a reload would interrupt a match, a tournament, an online game or the replay viewer. */
  canReloadNow(): boolean;
  /** Calls `fn` when another tab wrote the account store. */
  onAccountStoreWrite(fn: () => void): void;
  onCollectionChanged(reason: 'explicit' | 'incoming' | 'scope'): Promise<boolean> | boolean | void;
  changed(): void;
}
export interface AccountCloud extends AccountSaveActions {
  readonly repo: AccountRepository; readonly view: AccountSaveView;
  connect(session: Identity | null): Promise<void>; signOut(): Promise<void>; hold(): Promise<void>; start(): Promise<void>;
  prepareDeletion(): Promise<boolean>; deviceSecret(): string | null; reactivate(): Promise<void>;
  /** The tab became visible again: continues an idle poll that a hidden tab had stopped. */
  resume(): void;
}
class LocalCommitError extends Error {}
class ApiError extends Error { constructor(readonly status: number, readonly retryAfterMs = 0) { super('account save request'); } }
/** Poll while a deferred reload waits for the tab to be idle. */
const FOLLOW_POLL_MS = 1_000;
/**
 * Idle poll of a visible tab: another device's change shows up within 15 s. ~4 requests/min per tab, so several tabs stay far below the 60/min session limit.
 * Most polls are revision-only (`accountSavesPoll`) and carry no collections. A hidden tab with nothing to push does not poll; `resume()` polls once when it is visible again.
 */
const IDLE_MS = 15_000, MAX_BACKOFF_MS = 300_000, DEFAULT_RETRY_AFTER_MS = 60_000;
const retryAfterMs = (res: Response): number => {
  const v = Number(res.headers?.get('Retry-After'));
  return Number.isFinite(v) && v > 0 ? Math.min(v * 1000, MAX_BACKOFF_MS) : DEFAULT_RETRY_AFTER_MS;
};
const versionOf = (raw: unknown, empty = false): Version => {
  if (!raw || typeof raw !== 'object') throw new Error('invalid collection response');
  const r = raw as Record<string, unknown>, collection = normalizeCollection(r.collection);
  if (!collection || !Number.isSafeInteger(r.revision) || (r.revision as number) < (empty ? 0 : 1)) throw new Error('invalid collection response');
  return { collection, revision: r.revision as number };
};

/** Account CAS sync is independent of the old guest LWW outbox. Every asynchronous result is session and scope bound. */
export function createAccountCloud(d: Deps): AccountCloud {
  let session: Identity | null = null, connection = 0, token: string | null = null;
  let idlePaused = false, known: { remote: Candidates; connection: number; token: string } | null = null;
  let busy = false, timerId = 0, dueAt = 0, failures = 0, backoffUntil = 0, rerun = false, holdFailed = false, reactivating = false;
  let status: AccountSaveView['status'] = 'signed-out';
  let candidates: AccountSaveCandidate[] = [], snapshots: AccountSaveSnapshot[] = [];
  let prepared: { remote: Candidates; local: LocalCapture; connection: number } | null = null;
  const repo = new AccountRepository({ guest: d.guest.repo, kv: d.kv, exclusive: d.exclusive, genId: d.genId, onWrite: () => { arm(300); } });
  try { if (repo.root().disabled) status = 'disabled'; } catch { status = 'local-error'; }
  const view: AccountSaveView = {
    get scope() { return repo.scope; }, get epoch() { return repo.epoch; }, get busy() { return busy; },
    get guestHeld() { try { return repo.root().holdGuest; } catch { return false; } },
    get status() { return status; }, get candidates() { return candidates; }, get snapshots() { return snapshots; },
  };
  function changed(): void { d.changed(); }
  /**
   * Another tab changed the account root. A tab without a session never reaches `refresh`, so it follows the new scope here.
   * Writes stay fenced from the moment the scope is seen. The reload waits until nothing is in play, then runs the `scope` path.
   */
  let followPolling = false;
  async function followForeignScope(): Promise<void> {
    try { if (!repo.refreshScope()) return; } catch { return; }
    status = 'paused'; changed();
    await reloadWhenIdle();
  }
  async function reloadWhenIdle(): Promise<void> {
    if (!d.canReloadNow()) {
      if (!followPolling) { followPolling = true; d.schedule(FOLLOW_POLL_MS, () => { followPolling = false; void reloadWhenIdle(); }); }
      return;
    }
    await notify('scope');
  }
  d.onAccountStoreWrite(() => { void followForeignScope(); });
  /** An earlier request replaces a pending later timer (local writes must not wait for the idle interval); a backoff window is never undercut. */
  function arm(ms = IDLE_MS): void {
    if (!session || holdFailed) return;
    try { if (repo.root().disabled && !reactivating) return; } catch { status = 'local-error'; changed(); return; }
    // A hidden tab with nothing to push stops the idle poll; local writes and retries of a pending push still run.
    if (ms === IDLE_MS && d.hidden?.() && !pendingPush()) { idlePaused = true; return; }
    const now = Date.now(), due = Math.max(now + ms, backoffUntil);
    if (timerId && dueAt <= due) return;
    const id = ++timerId; dueAt = due;
    d.schedule(due - now, () => { if (id !== timerId) return; timerId = 0; void refresh(); });
  }
  function pendingPush(): boolean { try { return repo.state()?.dirty === true; } catch { return true; } }
  function resume(): void { if (idlePaused) { idlePaused = false; arm(0); } }
  function valid(c: number, scope: string | null, epoch: number): boolean { try { return c === connection && scope === repo.scope && epoch === repo.epoch && (!repo.root().disabled || reactivating); } catch { return false; } }
  async function hold(): Promise<void> {
    await d.guest.pause();
    try { await repo.hold(); holdFailed = false; }
    catch { holdFailed = true; status = 'local-error'; changed(); }
  }
  function deviceSecret(): string | null {
    try { const root = repo.root(); if (root.disabled) return null; return (root.scope === null ? null : root.accounts[root.scope]?.deviceToken) ?? d.kv.get(KEYS.syncToken); } catch { return null; }
  }
  async function prepareDeletion(): Promise<boolean> {
    reactivating = false;
    const durable = await repo.disableCloud();
    await d.guest.pause();
    holdFailed = !durable; status = durable ? 'disabled' : 'local-error'; changed();
    return durable;
  }
  async function call<T>(route: { method: string; path: string; res: (v: unknown) => v is T }, body?: unknown, query = ''): Promise<T> {
    if (!session || !token) throw new Error('no account device');
    const identity = session, secret = token, requestScope = repo.scope, requestEpoch = repo.epoch, requestConnection = connection;
    const { res, data } = await requestDeadline(async signal => {
      const res = await d.fetch(`${d.origin}${route.path}${query}`, {
        method: route.method, credentials: 'same-origin', cache: 'no-store', signal,
        headers: { Authorization: `Bearer ${secret}`, ...(route.method !== 'GET' ? { 'Content-Type': 'application/json', 'X-CSRF-Token': identity.csrfToken } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { res, data: res.ok ? await res.json() as unknown : null };
    }, 15_000);
    if (res.status === 410 && requestConnection === connection && repo.root().scope === requestScope && repo.root().epoch === requestEpoch) await prepareDeletion();
    if (!res.ok) throw new ApiError(res.status, res.status === 429 ? retryAfterMs(res) : 0);
    if (!route.res(data)) throw new Error('invalid account save response');
    return data;
  }
  function showCandidates(remote: Candidates, local: LocalCapture): void {
    candidates = [{ source: 'local', collection: local.collection }, { source: 'device', collection: remote.device.collection }, ...(remote.account ? [{ source: 'account' as const, collection: remote.account.collection }] : [])];
    for (const candidate of repo.state()?.conflicts ?? []) candidates.push({ source: 'local', localId: candidate.id, collection: candidate.collection });
    prepared = { remote, local, connection };
  }
  const parse = (raw: AccountSaveCandidates): Candidates => ({ account: raw.account === null ? null : versionOf(raw.account), device: { ...versionOf(raw.device, true), linked: raw.device.linked } });
  /** Revision-only poll against the last full read of this session and device; the server sends collections only when a revision or the link state differs. */
  async function readCandidates(): Promise<Candidates> {
    const held = known && known.connection === connection && known.token === token ? known.remote : null;
    const raw = held
      ? await call(ROUTES.accountSavesPoll, undefined, knownQuery({ account: held.account?.revision ?? null, device: held.device.revision, linked: held.device.linked }))
      : await call(ROUTES.accountSavesRead);
    if ('unchanged' in raw) { if (held) return held; throw new Error('invalid account save response'); }
    const remote = parse(raw);
    known = token === null ? null : { remote, connection, token };
    return remote;
  }
  async function notify(reason: 'explicit' | 'incoming' | 'scope'): Promise<void> {
    const scope = repo.scope, epoch = repo.epoch, generation = repo.state()?.generation;
    const acknowledged = await d.onCollectionChanged(reason);
    if (reason === 'incoming' && acknowledged === true) repo.acknowledgeHydration(scope, epoch, generation);
  }
  async function connect(next: Identity | null): Promise<void> {
    if (session?.accountId === next?.accountId && session?.csrfToken === next?.csrfToken) return;
    connection++; session = next; token = null; reactivating = false; prepared = null; candidates = []; snapshots = [];
    if (!next) {
      status = repo.root().disabled ? 'disabled' : 'signed-out';
      if (repo.scope !== null || repo.root().holdGuest) await hold();
      changed();
      return;
    }
    await hold();
    if (holdFailed) return;
    if (repo.root().disabled) { status = 'disabled'; changed(); return; }
    const root = repo.root();
    token = Object.prototype.hasOwnProperty.call(root.accounts, next.accountId) ? root.accounts[next.accountId].deviceToken : root.accountDevices?.[next.accountId] ?? (root.guestLinked ? null : d.kv.get(KEYS.syncToken));
    if (!token) { status = 'device-bound'; changed(); return; }
    if (busy) { rerun = true; return; }
    await refresh();
  }
  /** Only confirmed identity loss or explicit logout may discard account-scoped data. */
  async function signOut(): Promise<void> {
    connection++; session = null; token = null; reactivating = false; prepared = null; candidates = []; snapshots = [];
    if (repo.scope !== null || repo.root().holdGuest) await d.guest.pause();
    const previousScope = repo.scope;
    if (!(await repo.signOut())) { status = 'local-error'; changed(); return; }
    status = repo.root().disabled ? 'disabled' : 'signed-out'; changed();
    if (previousScope !== repo.scope) await notify('scope');
  }
  async function refresh(): Promise<void> {
    if (busy) { rerun = true; return; }
    if (!session || !token || holdFailed) return;
    if (repo.root().disabled && !reactivating) { status = 'disabled'; changed(); return; }
    busy = true; const c = connection; const scope = repo.scope, epoch = repo.epoch;
    let failed: Error | null = null;
    changed();
    try {
      if (repo.refreshScope()) { status = 'paused'; await notify('scope'); return; }
      if (repo.unreadChanges() && !repo.state()?.conflicts.length && d.canApplyIncoming()) {
        repo.fenceWrites(); await notify('incoming');
        if (!valid(c, scope, epoch)) return;
      }
      const remote = await readCandidates();
      if (!valid(c, scope, epoch)) return;
      const local = await repo.capture();
      if (!valid(c, scope, epoch)) return;
      showCandidates(remote, local);
      const state = repo.state();
      if (state?.conflicts.length) { status = 'conflict'; return; }
      if (scope === null && Object.prototype.hasOwnProperty.call(repo.root().accountDevices ?? {}, session.accountId) && remote.device.linked && remote.account) {
        if (!(await repo.activate({ accountId: session.accountId, collection: remote.account.collection, revision: remote.account.revision, deviceToken: token, capture: local, transferPreferences: false }))) throw new LocalCommitError();
        prepared = null; candidates = []; status = 'ready'; await notify('scope'); return;
      }
      if (scope !== session.accountId || !state || !remote.device.linked || !remote.account) { status = 'choose'; return; }
      // Selecting an unchanged account on another device advances only its revision.
      // The stored base still permits our pending collection to use that newer CAS revision.
      if (state.dirty && remote.account.revision !== state.revision && !collectionsEqual(state.base, remote.account.collection)) {
        if (collectionsEqual(state.collection, remote.account.collection)) {
          if (!(await repo.acknowledgePush(remote.account.collection, remote.account.revision, state.generation))) throw new LocalCommitError(); status = 'ready';
        } else status = 'conflict';
        return;
      }
      if (state.dirty) {
        const result = versionOf(await call(ROUTES.accountSavesWrite, { collection: state.collection, revision: remote.account.revision }));
        if (!valid(c, scope, epoch)) return;
        if (!(await repo.acknowledgePush(result.collection, result.revision, state.generation))) throw new LocalCommitError();
        status = repo.state()?.dirty ? 'pending' : 'ready';
      } else if (!collectionsEqual(state.collection, remote.account.collection)) {
        if (!d.canApplyIncoming()) { status = 'pending'; return; }
        if (await repo.adoptIncoming(remote.account.collection, remote.account.revision, state.generation)) { status = 'ready'; await notify('incoming'); }
        else status = 'pending';
      } else { if (!(await repo.acknowledgePush(remote.account.collection, remote.account.revision, state.generation))) throw new LocalCommitError(); status = 'ready'; }
    } catch (error) {
      if (c !== connection) return;
      failed = error as Error;
      if (error instanceof ApiError && error.status === 401) { session = null; token = null; connection++; }
      status = error instanceof LocalCommitError ? 'local-error' : error instanceof ApiError ? error.status === 410 ? 'disabled' : error.status === 409 ? 'conflict' : error.status === 401 ? 'signed-out' : error.status === 403 ? 'device-bound' : error.status === 429 ? 'rate-limited' : 'error' : 'error';
    } finally {
      busy = false;
      if (c === connection) {
        if (failed) {
          failures++;
          const wait = failed instanceof ApiError && failed.status === 429 ? failed.retryAfterMs : Math.min(IDLE_MS * 2 ** failures, MAX_BACKOFF_MS);
          backoffUntil = Date.now() + wait; timerId = 0; // drop any earlier pending timer
        } else { failures = 0; backoffUntil = 0; }
      }
      changed();
      if (rerun) { rerun = false; arm(0); } else arm();
    }
  }
  async function select(choice: 'local' | 'device' | 'account', localId?: string): Promise<void> {
    if (busy || !session || !token || !prepared || prepared.connection !== connection) return;
    if (repo.root().disabled && !reactivating) return;
    if (!repo.inputsReady()) { status = 'local-error'; changed(); return; }
    const selected = prepared, identity = session, secret = token, c = connection;
    const alternatives = repo.state()?.conflicts ?? [];
    const chosen = localId === undefined ? selected.local.collection : alternatives.find(candidate => candidate.id === localId)?.collection;
    if (!chosen || (localId !== undefined && choice !== 'local')) return;
    const scope = repo.scope, epoch = repo.epoch;
    busy = true; changed();
    try {
      const result = versionOf(await call(ROUTES.accountSavesSelect, { local: chosen, ...(alternatives.length ? { localBackups: [selected.local.collection, ...alternatives.map(candidate => candidate.collection)] } : {}), accountRevision: selected.remote.account?.revision ?? 0, deviceRevision: selected.remote.device.revision, choice }));
      if (!valid(c, scope, epoch)) return;
      if (!(await repo.activate({ accountId: identity.accountId, collection: result.collection, revision: result.revision, deviceToken: secret, capture: selected.local, transferPreferences: choice === 'local', reactivate: reactivating }))) { status = 'local-error'; return; }
      prepared = null; candidates = []; reactivating = false; status = 'ready'; await notify('explicit');
    } catch (error) { if (c === connection) { status = error instanceof ApiError ? error.status === 410 ? 'disabled' : error.status === 409 ? 'conflict' : 'error' : 'error'; prepared = null; } }
    finally { busy = false; changed(); arm(); }
  }
  async function loadSnapshots(): Promise<void> {
    if (busy || !session || !token || repo.root().disabled) return;
    const c = connection; busy = true; changed();
    try {
      const parsed = (await call(ROUTES.accountSavesSnapshots)).snapshots.map((s): AccountSaveSnapshot => ({ ...versionOf(s, true), id: s.id, name: s.name }));
      if (c === connection) snapshots = parsed;
    } catch { if (c === connection) status = 'error'; }
    finally { busy = false; changed(); arm(); }
  }
  async function restore(id: string): Promise<void> {
    if (busy || !session || !token || repo.root().disabled || repo.scope !== session.accountId) return;
    if (repo.state()?.conflicts.length) { status = 'conflict'; changed(); return; }
    const c = connection, scope = repo.scope, epoch = repo.epoch;
    const local = await repo.capture(), state = repo.state(); if (!state || !valid(c, scope, epoch)) return;
    busy = true; changed();
    try {
      const result = versionOf(await call(ROUTES.accountSavesRestore, { snapshotId: id, revision: state.revision, local: local.collection }));
      if (!valid(c, scope, epoch)) return;
      if (!(await repo.activate({ accountId: session.accountId, collection: result.collection, revision: result.revision, deviceToken: token, capture: local, transferPreferences: false }))) { status = 'local-error'; return; }
      snapshots = []; status = 'ready'; await notify('explicit');
    } catch (error) { if (c === connection) status = error instanceof ApiError ? error.status === 410 ? 'disabled' : error.status === 409 ? 'conflict' : 'error' : 'error'; }
    finally { busy = false; changed(); arm(); }
  }
  async function newDevice(): Promise<void> {
    if (busy || !session) return;
    const identity = session, c = connection; busy = true; changed();
    try {
      const secret = await requestDeadline(async signal => {
        const res = await d.fetch(`${d.origin}${ROUTES.deviceCreate.path}`, { method: ROUTES.deviceCreate.method, credentials: 'same-origin', signal, headers: { 'X-CSRF-Token': identity.csrfToken } });
        if (!res.ok) throw new Error('device registration');
        const raw = await res.json() as unknown;
        if (!ROUTES.deviceCreate.res(raw)) throw new Error('device response');
        return raw.secret;
      }, 15_000);
      if (c === connection) { token = secret; reactivating = repo.root().disabled; }
    } catch { if (c === connection) status = 'error'; }
    finally { busy = false; changed(); }
    if (c === connection && token) await refresh();
  }
  async function playAsGuest(): Promise<void> {
    if (busy) return;
    connection++; session = null; token = null;
    await d.guest.pause();
    if (!(await repo.playAsGuest())) { status = 'local-error'; changed(); return; }
    candidates = []; snapshots = []; prepared = null; status = repo.root().disabled ? 'disabled' : 'signed-out'; changed(); await notify('scope');
  }
  return { repo, view, connect, signOut, hold, prepareDeletion, deviceSecret, reactivate: newDevice, resume, refresh, select, restore, loadSnapshots, newDevice, playAsGuest,
    start: async () => { if (holdFailed) return; const root = repo.root(); if (root.disabled || root.scope !== null || root.holdGuest || root.guestLinked) { await d.guest.pause(); return; } await d.guest.start(); },
  };
}
