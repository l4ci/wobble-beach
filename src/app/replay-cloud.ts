import { ROUTES, routePath, type ReplaySummary } from '../../packages/shared/src/protocol';
import type { ReplayDoc } from '../storage/replay-codec';
import { requestDeadline } from './request-deadline';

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
interface Deps { origin: string; fetch: typeof fetch; deviceToken(): string | null }
export class ReplayRequestError extends Error {
  constructor(readonly status: number) { super(`replay request ${status}`); }
}
/** A 4xx the server will repeat forever; 401, 408 and 429 can succeed on a later attempt. */
export const isPermanentReplayRejection = (error: unknown): boolean => error instanceof ReplayRequestError
  && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);
/** Account bodies are opaque until ReplayService verifies them before playback. */
export class ReplayCloud implements ReplayCloudPort {
  private identity: ReplayIdentity | null = null;
  private generation = 0;
  constructor(private readonly deps: Deps) {}
  connect(identity: ReplayIdentity | null): void { this.identity = identity; this.generation++; }
  canUpload(): boolean { return !!this.identity && !!this.deps.deviceToken(); }
  private async call(route: { method: string; path: string }, params: Record<string, string> = {}, body?: ReplayDoc, scope: 'account' | 'share' | 'public' = 'account'): Promise<unknown> {
    const identity = this.identity, device = scope === 'public' ? null : this.deps.deviceToken(), generation = this.generation;
    if ((scope === 'account' && !identity) || (scope !== 'public' && !device)) throw new Error('no account device');
    const method = route.method;
    const result = await requestDeadline(async signal => {
      const res = await this.deps.fetch(`${this.deps.origin}${routePath(route.path, params)}`, {
        method, credentials: scope === 'public' ? 'omit' : 'same-origin', cache: 'no-store', signal,
        headers: { ...(scope !== 'public' ? { Authorization: `Bearer ${device}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(method !== 'GET' && identity ? { 'X-CSRF-Token': identity.csrfToken } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!res.ok) throw new ReplayRequestError(res.status);
      return method === 'GET' || scope === 'share' ? await res.json() as unknown : null;
    }, 15_000);
    if (scope !== 'public' && generation !== this.generation) throw new Error('replay session changed');
    return result;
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

type CloudDeps = Omit<Deps, 'origin'> & { origin: string | null };
/** The cloud only exists when the account API has an origin; without one, replays stay local and nothing is attached. */
export function createReplayCloud(deps: CloudDeps): ReplayCloud | null {
  return deps.origin === null ? null : new ReplayCloud({ ...deps, origin: deps.origin });
}
/** Attaches the replay cloud to the service, if there is one. */
export function attachReplayCloud(service: { setCloud(cloud: ReplayCloudPort): void }, deps: CloudDeps): ReplayCloud | null {
  const cloud = createReplayCloud(deps);
  if (cloud) service.setCloud(cloud);
  return cloud;
}
