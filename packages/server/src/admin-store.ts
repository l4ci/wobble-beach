import type { AdminStats } from '@wobble/shared';
export type StoredAdminStats = Pick<AdminStats, 'devices' | 'storage'>;
export interface AdminStore { stats(now:number):Promise<StoredAdminStats> }
export const DAY_MS = 86_400_000;
/** Current records in the inclusive rolling window; future timestamps never count. */
export const inWindow = (created:number, now:number, days:number):boolean => created >= now-days*DAY_MS && created <= now;
