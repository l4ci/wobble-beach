import type { AdminAccounts, AdminPlaytest, AdminStats } from '@wobble/shared';
import type { AdminConnections, PlaytestDevice, PlaytestMatch } from '@wobble/shared/protocol';

export interface AdminView {
  readonly allowed: boolean;
  /** `rate-limited`: the server refused with 429; nothing is sent until its Retry-After has passed, then `idle`. */
  readonly status: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  readonly stats: AdminStats | null;
  readonly accounts: AdminAccounts | null;
  readonly accountsStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  readonly connections: AdminConnections | null;
  readonly connectionsStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  readonly playtest: AdminPlaytest | null;
  readonly playtestStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
}
/** Which votes and comments of the playtest (#2982) to load; an absent field means all. */
export interface PlaytestQuery { controls?: PlaytestDevice; match?: PlaytestMatch; cursor?: string }
export interface AdminUi {
  readonly view: AdminView;
  refresh(): Promise<void>;
  loadAccounts(cursor?: string): Promise<void>;
  loadConnections(): Promise<void>;
  loadPlaytest(query: PlaytestQuery): Promise<void>;
  open(): void;
}
