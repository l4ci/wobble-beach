import type { AdminStats } from '../../../packages/shared';

export interface AdminView { readonly allowed: boolean; readonly status: 'idle' | 'loading' | 'ready' | 'error' | 'denied'; readonly stats: AdminStats | null }
export interface AdminUi { readonly view: AdminView; refresh(): Promise<void>; open(): void }
