import type { AdminAccounts, AdminStats } from '@wobble/shared';

export interface AdminView {
  readonly allowed: boolean;
  readonly status: 'idle' | 'loading' | 'ready' | 'error' | 'denied';
  readonly stats: AdminStats | null;
  readonly accounts: AdminAccounts | null;
  readonly accountsStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied';
}
export interface AdminUi {
  readonly view: AdminView;
  refresh(): Promise<void>;
  loadAccounts(cursor?: string): Promise<void>;
  open(): void;
}
