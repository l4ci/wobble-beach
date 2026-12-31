import { ROUTES, knownQuery, type AccountSave, type AccountSaveCandidates } from '@wobble/shared/protocol';
import { AccountRepository, resolveSaves } from '../storage/account-repository';
import type { AccountPosition, LocalCapture } from '../storage/account-root';
import { collectionsEqual } from '../storage/account-data';
import { normalizeCollection } from '../storage/account-protocol';
import { outfitsClash } from '../storage/sync-docs';
import type { KeyValueStore } from '../storage/kv-repository';
import type { Cloud } from './cloud';
import type { AccountSaveView, AccountSaveConflict, AccountSaveActions } from '../ui/contracts/account';
import { guestImportNoteOf } from './account-service';
import type { AccountReply, AccountRequestsFor } from './account-request';
import * as schedule from './account-schedule';
import { DEFAULT_RETRY_AFTER_MS, IDLE_MS, MAX_BACKOFF_MS, refreshFailureStatus, type ScheduleState } from './account-schedule';

interface Identity { accountId: string; csrfToken: string }
type Version = AccountSave;
type Candidates = AccountSaveCandidates;
interface Deps {
  guest: Cloud; kv: KeyValueStore; exclusive<T>(fn: () => Promise<T>): Promise<T>; genId(): string;
  /** The account adapter, bound here to this cloud's own session and device secret. */
  requests: AccountRequestsFor; schedule(ms: number, fn: () => void): void;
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
  connect(session: Identity | null): Promise<void>; signOut(): Promise<void>; unsentChange(): Promise<number | null>; hold(): Promise<void>; start(): Promise<void>;
  prepareDeletion(): Promise<boolean>; deviceSecret(): string | null; reactivate(): Promise<void>;
  /** Checks explicit logout before its server request, preserving a pending choice and its live session. */
  canSignOut(): boolean;
  /** The tab became visible again: continues an idle poll that a hidden tab had stopped. */
  resume(): void;
  /** The browser is online again: after failed polls the save is read at once, but never before a wait the server asked for is over. */
  online(): void;
  /** The last save reply of this session said the economy is live: guest gold and items are not imported. */
  guestImportNote(): boolean;
}
class LocalCommitError extends Error {}
class ApiError extends Error { constructor(readonly status: number, readonly retryAfterMs = 0, readonly code?: string) { super('account save request'); } }
/** The `error` code of a refused reply's body, if it carries one. */
const errorCode = (body: unknown): string | undefined => {
  const code = body && typeof body === 'object' ? (body as Record<string, unknown>).error : undefined;
  return typeof code === 'string' ? code : undefined;
};
const retryAfterMs = (res: AccountReply): number => {
  const after = res.kind === 'unauthorized' || res.kind === 'failed' ? res.retryAfterMs : null;
  return after === null ? DEFAULT_RETRY_AFTER_MS : Math.min(after, MAX_BACKOFF_MS);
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
  let known: { remote: Candidates; connection: number; token: string } | null = null;
  let sched: ScheduleState = schedule.initSchedule();
  let busy = false, rerun = false, holdFailed = false, reactivating = false;
  /** A 409 already caused one immediate re-read; a second one in a row is a failure with backoff. */
  let reread = false;
  let status: AccountSaveView['status'] = 'signed-out';
  /** The device save holds changes the account never saw, as last shown: `ready` is then a save on its way (#2888). */
  let unsent = false;
  /** The browser came online while a refresh was under way: if that one fails, it is repeated at once. */
  let cameOnline = false;
  /** What the last save reply of a connection said about the economy (#1347); a new connection starts without the note. */
  let economyNote = { live: false, connection: -1 };
  /**
   * The open conflict: exactly two saves, shown to the player, and what a choice needs. `tab`: a stale result of another
   * tab of this browser, settled on this device. `account`: this device against the account, settled by `select`.
   */
  let conflict: AccountSaveConflict | null = null;
  let pending: { kind: 'account'; remote: Candidates; local: LocalCapture; other?: Version['collection']; connection: number } | { kind: 'tab'; id: string; generation: number; connection: number } | null = null;
  // Bound to the session and device secret this cloud holds, which can differ from the stored one (a new device's secret).
  const api = d.requests({ identity: () => session, deviceToken: () => token });
  const repo = new AccountRepository({ guest: d.guest.repo, kv: d.kv, exclusive: d.exclusive, genId: d.genId, onWrite: () => {
    arm(300);
    // Only a write that starts or ends the wait for a push changes the shown state.
    if (status === 'ready' && pendingPush() !== unsent) changed();
  } });
  try { if (repo.cloudState().disabled) status = 'disabled'; } catch { status = 'local-error'; }
  const view: AccountSaveView = {
    get scope() { return repo.scope; }, get epoch() { return repo.epoch; }, get busy() { return busy; },
    get status() { return status === 'ready' && unsent ? 'pending' : status; }, get conflict() { return conflict; },
  };
  function changed(): void { unsent = pendingPush(); d.changed(); }
  /**
   * Another tab changed the account root. A tab without a session never reaches `refresh`, so it follows the new scope here.
   * Writes stay fenced from the moment the scope is seen. The reload waits until nothing is in play, then runs the `scope` path.
   */
  async function followForeignScope(): Promise<void> {
    try { if (!repo.refreshScope()) return; } catch { return; }
    status = 'paused'; changed();
    await reloadWhenIdle();
  }
  async function reloadWhenIdle(): Promise<void> {
    const wait = schedule.followWait(sched, d.canReloadNow());
    sched = wait.state;
    if (wait.pollInMs !== null) d.schedule(wait.pollInMs, () => { sched = schedule.followPolled(sched); void reloadWhenIdle(); });
    if (wait.reload) await notify('scope');
  }
  d.onAccountStoreWrite(() => { void followForeignScope(); });
  /** Which timer and backoff rules apply is decided in `account-schedule.ts`; this runs the effects through the injected scheduler. */
  function arm(ms = IDLE_MS): void {
    if (!session || holdFailed) return;
    try { if (repo.cloudState().disabled && !reactivating) return; } catch { status = 'local-error'; changed(); return; }
    const next = schedule.arm(sched, { ms, now: Date.now(), hidden: d.hidden?.() === true, pendingPush: pendingPush() });
    sched = next.state;
    for (const fx of next.effects) d.schedule(fx.delayMs, () => { const due = schedule.fire(sched, fx.id); sched = due.state; if (due.refresh) void refresh(); });
  }
  function pendingPush(): boolean { try { return repo.state()?.dirty === true; } catch { return true; } }
  function resume(): void { const next = schedule.resume(sched); sched = next.state; if (next.armNow) arm(0); }
  function online(): void {
    if (busy) { cameOnline = true; return; }
    const back = schedule.online(sched, Date.now()); sched = back.state;
    if (back.next === 'arm') arm(0);
    if (back.next !== 'refresh') return;
    // The failure is over as far as this device knows: no warning while the answer is on its way.
    if (status === 'error') status = 'pending';
    void refresh();
  }
  function valid(c: number, scope: string | null, epoch: number): boolean { try { return c === connection && scope === repo.scope && epoch === repo.epoch && (!repo.cloudState().disabled || reactivating); } catch { return false; } }
  async function hold(): Promise<void> {
    await d.guest.pause();
    try { await repo.hold(); holdFailed = false; }
    catch { holdFailed = true; status = 'local-error'; changed(); }
  }
  function deviceSecret(): string | null {
    try { return repo.currentDeviceToken(); } catch { return null; }
  }
  async function prepareDeletion(): Promise<boolean> {
    reactivating = false;
    return fenceDeletion(await repo.disableCloud());
  }
  /** A deletion answer disables only while the device is still where the request left; the owner judges that under the lock. */
  async function deletionAnswered(at: AccountPosition): Promise<void> {
    const durable = await repo.disableCloudAt(at);
    if (durable === null) return;
    reactivating = false; await fenceDeletion(durable);
  }
  async function fenceDeletion(durable: boolean): Promise<boolean> {
    await d.guest.pause();
    holdFailed = !durable; status = durable ? 'disabled' : 'local-error'; changed();
    return durable;
  }
  async function call<T>(route: { method: string; path: string; res: (v: unknown) => v is T }, body?: unknown, query = ''): Promise<T> {
    if (!session || !token) throw new Error('no account device');
    const requestScope = repo.scope, requestEpoch = repo.epoch, requestConnection = connection;
    const reply = await api.send(route, { query, errorBody: true, ...(body !== undefined ? { body } : {}) });
    // Nothing came back (network, deadline) or nothing was sent: a plain failure, not an API status.
    if (reply.kind === 'signed-out' || reply.status === 0) throw new Error('account save request');
    const res = { status: reply.status, ok: reply.kind === 'ok' }, data = reply.kind === 'ok' ? reply.body : null;
    if (res.status === 410 && requestConnection === connection) await deletionAnswered({ scope: requestScope, epoch: requestEpoch });
    if (!res.ok) throw new ApiError(res.status, res.status === 429 ? retryAfterMs(reply) : 0, errorCode(reply.body));
    if (!route.res(data)) throw new Error('invalid account save response');
    // Every call is a save route. An unchanged poll carries no save and keeps what the last full reply said.
    if (requestConnection === connection && !(data && typeof data === 'object' && 'unchanged' in data)) economyNote = { live: guestImportNoteOf(data), connection };
    return data;
  }
  /** Keeps the shown object while its two saves stay the same, so a popup in its confirm step is not reset by a poll. */
  function openConflict(next: NonNullable<typeof pending>, pair: AccountSaveConflict): void {
    pending = next; status = 'conflict';
    if (!conflict || JSON.stringify(conflict) !== JSON.stringify(pair)) conflict = pair;
  }
  function closeConflict(): void { pending = null; conflict = null; }
  /**
   * Keeps one save: the server writes it to the account, linking a guest device and deleting its guest docs; then the device
   * takes the kept save. `dropGuest` deletes the losing guest save of this device after that commit.
   */
  async function commitSelect(choice: 'local' | 'account', remote: Candidates, local: LocalCapture, dropGuest: boolean, c: number, scope: string | null, epoch: number, other = remote.account?.collection): Promise<void> {
    const identity = session!, secret = token!;
    // The select deletes data on the server: never before this device can store what it keeps.
    if (!repo.inputsReady()) throw new LocalCommitError();
    const staging = await repo.stageSelection(identity.accountId, local, other ?? null);
    if (!staging) throw new LocalCommitError();
    const chosen = choice === 'local' ? local.collection : other!;
    // A previous select may have committed before the device failed. The original account candidate is now
    // device-held recovery data, so send it as the local payload when the player chooses it on retry.
    const wireChoice = choice === 'account' && remote.account && collectionsEqual(chosen, remote.account.collection) ? 'account' : 'local';
    let result: ReturnType<typeof versionOf>;
    try {
      // A linked device cannot adopt a local save again (#1865). Its conflict/recovery choice is a normal fenced write.
      result = versionOf(remote.device.linked && wireChoice === 'local'
        ? await call(ROUTES.accountSavesWrite, { collection: chosen, revision: remote.account?.revision ?? 0 })
        : await call(ROUTES.accountSavesSelect, { local: wireChoice === 'local' ? chosen : local.collection, accountRevision: remote.account?.revision ?? 0, deviceRevision: remote.device.revision, choice: wireChoice }));
    } catch (error) {
      // Only this call's new staging may be cancelled after a definitive rejection. Joining another
      // request makes it shared: that request may already have committed, even when this one gets 409.
      if (staging === 'created' && error instanceof ApiError && error.status === 409) await repo.cancelSelection(local);
      throw error;
    }
    if (!valid(c, scope, epoch)) return;
    if (!(await repo.activate({ accountId: identity.accountId, collection: result.collection, revision: result.revision, deviceToken: secret, capture: local, transferPreferences: choice === 'local', reactivate: reactivating, dropGuest }))) throw new LocalCommitError();
    closeConflict(); reactivating = false; status = 'ready'; await notify('explicit');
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
    const scope = repo.scope, epoch = repo.epoch, generation = repo.pendingSelection()?.local.generation ?? repo.state()?.generation;
    const acknowledged = await d.onCollectionChanged(reason);
    if (reason === 'incoming' && acknowledged === true) repo.acknowledgeHydration(scope, epoch, generation);
  }
  async function connect(next: Identity | null): Promise<void> {
    if (session?.accountId === next?.accountId && session?.csrfToken === next?.csrfToken) return;
    connection++; session = next; token = null; reactivating = false; closeConflict();
    if (!next) {
      status = repo.cloudState().disabled ? 'disabled' : 'signed-out';
      if (repo.scope !== null || repo.cloudState().holdGuest) await hold();
      changed();
      return;
    }
    await hold();
    if (holdFailed) return;
    if (repo.cloudState().disabled) { status = 'disabled'; changed(); return; }
    token = repo.deviceToken(next.accountId);
    if (!token) { status = 'device-bound'; changed(); return; }
    if (busy) { rerun = true; return; }
    await refresh();
  }
  function canSignOut(): boolean {
    try { return !repo.pendingSelection(); } catch { return false; }
  }
  /** Only confirmed identity loss or explicit logout may discard account-scoped data. */
  async function signOut(): Promise<void> {
    if (!canSignOut()) return;
    connection++; session = null; token = null; reactivating = false; closeConflict();
    if (repo.scope !== null || repo.cloudState().holdGuest) await d.guest.pause();
    const previousScope = repo.scope;
    if (!(await repo.signOut())) { status = 'local-error'; changed(); return; }
    status = repo.cloudState().disabled ? 'disabled' : 'signed-out'; changed();
    if (previousScope !== repo.scope) await notify('scope');
  }
  /** The latest pass; `unsentChange` waits for one that already runs. */
  let running: Promise<void> = Promise.resolve();
  function refresh(): Promise<void> {
    if (busy) { rerun = true; return Promise.resolve(); }
    const next = pass();
    running = next.catch(() => undefined);
    return next;
  }
  /** Sends what still waits, before a sign-out drops it. Null when the account has everything, else the generation that stays behind. */
  async function unsentChange(): Promise<number | null> {
    if (busy) await running;
    if (pendingPush()) await refresh();
    try { const state = repo.state(); return state?.dirty ? state.generation : null; } catch { return null; }
  }
  async function pass(): Promise<void> {
    if (!session || !token || holdFailed) return;
    if (repo.cloudState().disabled && !reactivating) { status = 'disabled'; changed(); return; }
    busy = true; const c = connection; const scope = repo.scope, epoch = repo.epoch;
    let failed: Error | null = null, retried = false;
    changed();
    try {
      if (repo.refreshScope()) { closeConflict(); status = 'paused'; await notify('scope'); return; }
      if (repo.unreadChanges() && !repo.state()?.conflicts.length && d.canApplyIncoming()) {
        repo.fenceWrites(); await notify('incoming');
        if (!valid(c, scope, epoch)) return;
      }
      const remote = await readCandidates();
      if (!valid(c, scope, epoch)) return;
      const local = await repo.capture();
      if (!valid(c, scope, epoch)) return;
      const state = repo.state();
      const recovery = repo.pendingSelection();
      if (recovery?.accountId === session.accountId) {
        // The slot clash (#2687) that asked the player still stands after a failed request.
        const decision = outfitsClash([], recovery.local.collection, recovery.other ?? []) ? 'conflict' : resolveSaves(recovery.local.collection, recovery.other, true);
        if (decision !== 'conflict' && remote.account && !collectionsEqual(remote.account.collection, recovery.local.collection) && !collectionsEqual(remote.account.collection, recovery.other ?? [])) {
          if (!(await repo.advanceSelection(decision === 'adopt-account' ? 'other' : 'local', remote.account.collection))) throw new LocalCommitError();
          rerun = true; return;
        }
        if (decision !== 'conflict') {
          await commitSelect(decision === 'adopt-account' ? 'account' : 'local', remote, recovery.local, false, c, scope, epoch, recovery.other ?? undefined); return;
        }
        openConflict({ kind: 'account', remote, local: recovery.local, other: recovery.other ?? [], connection: c }, {
          local: { source: 'local', collection: recovery.local.collection }, other: { source: 'account', collection: recovery.other ?? [] },
        }); return;
      }
      // Every branch below that ends without a conflict closes the one that was open. No branch writes while one is open.
      // Stale results of other tabs come first; each one is settled on this device before the account pair.
      const tab = state?.conflicts[0];
      if (state && tab) { openConflict({ kind: 'tab', id: tab.id, generation: state.generation, connection: c }, { local: { source: 'local', collection: state.collection }, other: { source: 'tab', collection: tab.collection } }); return; }
      if (scope === null && repo.hasDevice(session.accountId) && remote.device.linked && remote.account) {
        // Only guest progress made since this device linked or signed out is asked about; an unchanged guest save yields to the account.
        const relink = resolveSaves(local.collection, remote.account.collection, repo.guestChangedSince(session.accountId, local.collection));
        if (relink === 'conflict') { openConflict({ kind: 'account', remote, local, connection: c }, { local: { source: 'local', collection: local.collection }, other: { source: 'account', collection: remote.account.collection } }); return; }
        if (relink !== 'adopt-local') {
          if (!(await repo.activate({ accountId: session.accountId, collection: remote.account.collection, revision: remote.account.revision, deviceToken: token, capture: local, transferPreferences: false }))) throw new LocalCommitError();
          closeConflict(); status = 'ready'; await notify('scope'); return;
        }
      }
      if (scope !== session.accountId || !state || !remote.device.linked || !remote.account) {
        // This device joins the account: its save never reached the account, so it counts as changed.
        const decision = resolveSaves(local.collection, remote.account?.collection ?? null, true);
        if (decision === 'conflict') { openConflict({ kind: 'account', remote, local, connection: c }, { local: { source: 'local', collection: local.collection }, other: { source: 'account', collection: remote.account!.collection } }); return; }
        closeConflict();
        await commitSelect(decision === 'adopt-account' ? 'account' : 'local', remote, local, false, c, scope, epoch);
        return;
      }
      // Selecting an unchanged account on another device advances only its revision.
      // The stored base still permits our pending collection to use that newer CAS revision.
      const diverged = state.dirty && remote.account.revision !== state.revision && !collectionsEqual(state.base, remote.account.collection);
      // A version from before the outfit slots (#2687) drops them and keeps the revision, so a slot filled since then can hide one of the account.
      const unseen = state.dirty && outfitsClash(state.base, state.collection, remote.account.collection);
      const decision = unseen ? 'conflict' : diverged ? resolveSaves(state.collection, remote.account.collection, true) : null;
      if (decision === 'conflict') { openConflict({ kind: 'account', remote, local, connection: c }, { local: { source: 'local', collection: state.collection }, other: { source: 'account', collection: remote.account.collection } }); return; }
      closeConflict();
      if (decision === 'equal') {
        if (!(await repo.acknowledgePush(remote.account.collection, remote.account.revision, state.generation))) throw new LocalCommitError(); status = 'ready';
      } else if (decision === 'adopt-account') {
        // The device save is empty: the account save replaces it without a question.
        if (!(await repo.activate({ accountId: session.accountId, collection: remote.account.collection, revision: remote.account.revision, deviceToken: token, capture: local, transferPreferences: false }))) throw new LocalCommitError();
        status = 'ready'; await notify('explicit');
      } else if (state.dirty) {
        // `adopt-local` lands here too: the account save is empty, so this push replaces it under the same revision check.
        const reply = await call(ROUTES.accountSavesWrite, { collection: state.collection, revision: remote.account.revision });
        const result = versionOf(reply);
        if (!valid(c, scope, epoch)) return;
        // While live the server kept its own protected fields (#1347 T9): take them, else the outbox never gets clean.
        if (!(await repo.acknowledgePush(result.collection, result.revision, state.generation, guestImportNoteOf(reply) ? { sent: state.collection } : undefined, state.collection))) throw new LocalCommitError();
        status = repo.state()?.dirty ? 'pending' : 'ready';
        // The reply brought outfit slots this save did not know (#2687): the menu loads them before the player can save over them.
        if (repo.unreadChanges() && !repo.state()?.conflicts.length && d.canApplyIncoming()) { repo.fenceWrites(); await notify('incoming'); }
      } else if (!collectionsEqual(state.collection, remote.account.collection)) {
        if (!d.canApplyIncoming()) { status = 'pending'; return; }
        if (await repo.adoptIncoming(remote.account.collection, remote.account.revision, state.generation)) { status = 'ready'; await notify('incoming'); }
        else status = 'pending';
      } else { if (!(await repo.acknowledgePush(remote.account.collection, remote.account.revision, state.generation))) throw new LocalCommitError(); status = 'ready'; }
    } catch (error) {
      if (c !== connection) return;
      // `conflict` and its pair exist only together: a failed pass shows its own status, the next good one reopens the pair.
      closeConflict();
      if (error instanceof ApiError && error.status === 409 && !reread) {
        // The account moved under this request: read it again at once; the next pass shows the conflict, it never writes over it.
        reread = retried = true; known = null; rerun = true; status = 'pending';
      } else {
        failed = error as Error;
        if (error instanceof ApiError && error.status === 401) { session = null; token = null; connection++; }
        status = refreshFailureStatus(error instanceof LocalCommitError ? { kind: 'local' } : error instanceof ApiError ? { kind: 'api', status: error.status, code: error.code } : { kind: 'other' });
      }
    } finally {
      busy = false;
      if (!retried) reread = false;
      if (c === connection) sched = schedule.settle(sched, { failed: failed !== null, retryAfterMs: failed instanceof ApiError && failed.status === 429 ? failed.retryAfterMs : null, now: Date.now() });
      changed();
      if (rerun) { rerun = false; arm(0); } else arm();
      if (cameOnline) { cameOnline = false; online(); }
    }
  }
  /**
   * The player keeps one save of the open conflict. Server select and device activation commit separately:
   * a later local failure retains the staged candidates for another choice, without rolling back the server.
   */
  async function resolve(keep: 'local' | 'other'): Promise<void> {
    if (busy || !session || !token || !pending || pending.connection !== connection) return;
    if (repo.cloudState().disabled && !reactivating) return;
    const p = pending, c = connection, scope = repo.scope, epoch = repo.epoch;
    busy = true; changed();
    try {
      if (p.kind === 'tab') {
        if (!(await repo.resolveTabConflict(p.id, keep, p.generation))) { rerun = true; return; }
        closeConflict(); status = 'pending';
        if (keep === 'other') await notify('incoming');
        rerun = true; return;
      }
      if (!repo.inputsReady()) { status = 'local-error'; return; }
      // A save that changed while the popup was open is a new pair: show it instead of deleting on the old one.
      const now = await repo.capture();
      if (!valid(c, scope, epoch)) return;
      if (!collectionsEqual(now.collection, p.local.collection)) { rerun = true; return; }
      if (p.other && p.remote.account && !collectionsEqual(p.remote.account.collection, p.local.collection) && !collectionsEqual(p.remote.account.collection, p.other)) {
        // A third save arrived during recovery. Settle the original pair locally first, then show the
        // retained candidate against that new save; no unseen server progress is overwritten.
        if (!(await repo.advanceSelection(keep, p.remote.account.collection))) throw new LocalCommitError();
        pending = null; rerun = true; return;
      }
      await commitSelect(keep === 'local' ? 'local' : 'account', p.remote, p.local, keep === 'other', c, scope, epoch, p.other);
    } catch (error) {
      if (c !== connection) return;
      if (error instanceof ApiError && error.status === 410) { closeConflict(); status = 'disabled'; return; }
      // A rejected CAS did not delete a save; refresh the current pair. Other failures retain the durable
      // original candidates, including an ambiguous response after the server already committed.
      status = 'conflict';
      if (error instanceof LocalCommitError || (error instanceof ApiError && error.status === 409)) { pending = null; rerun = true; }
    } finally { busy = false; changed(); if (rerun) { rerun = false; arm(0); } else arm(); }
  }
  async function newDevice(): Promise<void> {
    if (busy || !session) return;
    const c = connection; busy = true; changed();
    try {
      // Session alone: the device is what this request creates. Never cached (#1505).
      const reply = await api.send(ROUTES.deviceCreate, { auth: { session: 'required', device: 'none' } });
      if (reply.kind !== 'ok') throw new Error('device registration');
      if (!ROUTES.deviceCreate.res(reply.body)) throw new Error('device response');
      const secret = reply.body.secret;
      if (c === connection) { token = secret; reactivating = repo.cloudState().disabled; }
    } catch { if (c === connection) status = 'error'; }
    finally { busy = false; changed(); }
    if (c === connection && token) await refresh();
    else if (rerun) { rerun = false; arm(0); }   // the identity changed meanwhile: its save read waited for this request
  }
  return { repo, view, connect, canSignOut, signOut, unsentChange, hold, prepareDeletion, deviceSecret, reactivate: newDevice, resume, online, refresh, resolve, newDevice,
    guestImportNote: () => economyNote.live && economyNote.connection === connection,
    start: async () => { if (holdFailed) return; const root = repo.cloudState(); if (root.disabled || root.scope !== null || root.holdGuest || root.guestLinked) { await d.guest.pause(); return; } await d.guest.start(); },
  };
}
