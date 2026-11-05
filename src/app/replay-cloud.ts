import type { ReplaySummary } from '../../packages/shared';
import type { ReplayDoc } from '../storage/replay-codec';
import { requestDeadline } from './request-deadline';

export interface ReplayIdentity { accountId: string; csrfToken: string }
export interface ReplayCloudPort {
  connect(identity: ReplayIdentity | null): void;
  list(): Promise<ReplaySummary[]>;
  upload(doc: ReplayDoc): Promise<void>;
  load(id: string): Promise<unknown>;
  remove(id: string): Promise<void>;
}
interface Deps { origin: string; fetch: typeof fetch; deviceToken(): string | null }
/** Account bodies are opaque until ReplayService verifies them before playback. */
export class ReplayCloud implements ReplayCloudPort {
  private identity: ReplayIdentity | null = null;
  private generation = 0;
  constructor(private readonly deps: Deps) {}
  connect(identity: ReplayIdentity | null): void { this.identity = identity; this.generation++; }
  private async call(path: string, method = 'GET', body?: ReplayDoc): Promise<unknown> {
    const identity = this.identity, device = this.deps.deviceToken(), generation = this.generation;
    if (!identity || !device) throw new Error('no account device');
    const result = await requestDeadline(async signal => {
      const res = await this.deps.fetch(`${this.deps.origin}/account/replays${path}`, {
        method, credentials: 'same-origin', cache: 'no-store', signal,
        headers: { Authorization: `Bearer ${device}`, ...(method !== 'GET' ? { 'Content-Type': 'application/json', 'X-CSRF-Token': identity.csrfToken } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!res.ok) throw new Error(`replay request ${res.status}`);
      return method === 'GET' ? await res.json() as unknown : null;
    }, 15_000);
    if (generation !== this.generation) throw new Error('replay session changed');
    return result;
  }
  async list(): Promise<ReplaySummary[]> {
    const data = await this.call('') as { replays?: unknown };
    if (!Array.isArray(data?.replays) || !data.replays.every(row => row && typeof row.id === 'string' && Number.isSafeInteger(row.createdAt) && row.createdAt >= 0)) throw new Error('invalid replay list');
    return data.replays.slice(0, 20) as ReplaySummary[];
  }
  async upload(doc: ReplayDoc): Promise<void> { await this.call(`/${encodeURIComponent(doc.id)}`, 'PUT', doc); }
  load(id: string): Promise<unknown> { return this.call(`/${encodeURIComponent(id)}`); }
  async remove(id: string): Promise<void> { await this.call(`/${encodeURIComponent(id)}`, 'DELETE'); }
}
