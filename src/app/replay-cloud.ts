import { ROUTES, type ReplaySummary } from '@wobble/shared/protocol';
import type { ReplayDoc } from '../storage/replay-codec';
import type { AccountAuth, AccountRequests, AccountRequestsFor } from './account-request';

export interface ReplayIdentity { accountId: string; csrfToken: string }
export interface ReplayCloudPort {
  connect(identity: ReplayIdentity | null): void;
  /** False when an upload cannot be attempted (no signed-in account or no device secret). Absent means assume true. */
  canUpload?(): boolean;
  list(): Promise<ReplaySummary[]>;
  upload(doc: ReplayDoc): Promise<void>;
  load(id: string): Promise<unknown>;
  remove(id: string): Promise<void>;
  share(doc: ReplayDoc): Promise<string>;
  loadShared(shareId: string): Promise<unknown>;
}
interface Deps { requests: AccountRequestsFor; deviceToken(): string | null }
export class ReplayRequestError extends Error {
  constructor(readonly status: number) { super(`replay request ${status}`); }
}
/** A 4xx the server will repeat forever; 401, 408 and 429 can succeed on a later attempt. */
export const isPermanentReplayRejection = (error: unknown): boolean => error instanceof ReplayRequestError
  && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);
/**
 * `account`: the session and the device secret. `share`: the device secret, plus the session's CSRF token when signed in.
 * `public`: a shared replay, read without cookie or credential.
 */
const AUTH: Record<'account' | 'share' | 'public', AccountAuth> = {
  account: { session: 'required', device: 'required' },
  share: { session: 'if-held', device: 'required' },
  public: 'public',
};
/** Account bodies are opaque until ReplayService verifies them before playback. */
export class ReplayCloud implements ReplayCloudPort {
  private identity: ReplayIdentity | null = null;
  private generation = 0;
  private readonly api: AccountRequests;
  constructor(private readonly deps: Deps) {
    // Bound to the identity this cloud was last connected with, read when a request is sent.
    this.api = deps.requests({ identity: () => this.identity, deviceToken: () => deps.deviceToken() });
  }
  connect(identity: ReplayIdentity | null): void { this.identity = identity; this.generation++; }
  canUpload(): boolean { return !!this.identity && !!this.deps.deviceToken(); }
  private async call(route: { method: string; path: string }, params: Record<string, string> = {}, body?: ReplayDoc, scope: 'account' | 'share' | 'public' = 'account'): Promise<unknown> {
    const generation = this.generation;
    const reply = await this.api.send(route, { params, auth: AUTH[scope], ...(body ? { body } : {}) });
    if (reply.kind === 'signed-out') throw new Error('no account device');
    // Status 0: no reply (network, deadline). Only an HTTP refusal is a ReplayRequestError, so its status reaches the toast.
    if (reply.kind !== 'ok') throw reply.status === 0 ? new Error('replay request') : new ReplayRequestError(reply.status);
    const read = route.method === 'GET' || scope === 'share';
    if (read && reply.body === undefined) throw new Error('invalid replay reply');
    if (scope !== 'public' && generation !== this.generation) throw new Error('replay session changed');
    return read ? reply.body : null;
  }
  async share(doc: ReplayDoc): Promise<string> {
    const reply = await this.call(ROUTES.replayShare, {}, doc, 'share');
    if (!ROUTES.replayShare.res(reply)) throw new Error('invalid replay share');
    return reply.shareId;
  }
  loadShared(shareId: string): Promise<unknown> { return this.call(ROUTES.replayShared, { shareId }, undefined, 'public'); }
  async list(): Promise<ReplaySummary[]> {
    const data = await this.call(ROUTES.accountReplays);
    if (!ROUTES.accountReplays.res(data)) throw new Error('invalid replay list');
    return data.replays.slice(0, 20);
  }
  async upload(doc: ReplayDoc): Promise<void> { await this.call(ROUTES.accountReplayPut, { id: doc.id }, doc); }
  load(id: string): Promise<unknown> { return this.call(ROUTES.accountReplayRead, { id }); }
  async remove(id: string): Promise<void> { await this.call(ROUTES.accountReplayDelete, { id }); }
}

type CloudDeps = Omit<Deps, 'requests'> & { requests: AccountRequestsFor | null };
/** The cloud only exists when there is an account API; without one, replays stay local and nothing is attached. */
function createReplayCloud(deps: CloudDeps): ReplayCloud | null {
  return deps.requests === null ? null : new ReplayCloud({ ...deps, requests: deps.requests });
}
/** Attaches the replay cloud to the service, if there is one. */
export function attachReplayCloud(service: { setCloud(cloud: ReplayCloudPort): void }, deps: CloudDeps): ReplayCloud | null {
  const cloud = createReplayCloud(deps);
  if (cloud) service.setCloud(cloud);
  return cloud;
}
