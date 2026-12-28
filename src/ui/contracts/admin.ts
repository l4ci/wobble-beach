import type { AdminAccounts, AdminStats } from '@wobble/shared';
import type { AdminConnections } from '@wobble/shared/protocol';

export interface AdminView {
  readonly allowed: boolean;
  /** `rate-limited`: the server refused with 429; nothing is sent until its Retry-After has passed, then `idle`. */
  readonly status: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  readonly stats: AdminStats | null;
  readonly accounts: AdminAccounts | null;
  readonly accountsStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  readonly connections: AdminConnections | null;
  readonly connectionsStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
}
export interface AdminUi {
  readonly view: AdminView;
  refresh(): Promise<void>;
  loadAccounts(cursor?: string): Promise<void>;
  loadConnections(): Promise<void>;
  open(): void;
}
