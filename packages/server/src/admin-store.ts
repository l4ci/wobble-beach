import type { AdminGrowthDay, AdminStats } from '@wobble/shared';
export type StoredAdminStats = Pick<AdminStats, 'devices' | 'storage'>;
export type DeviceDay = Omit<AdminGrowthDay, 'accounts'>;
export interface AdminStore {
 stats(now:number):Promise<StoredAdminStats>;
 /** New active devices per UTC day of the series up to `now`; days without one are absent. */
 devicesPerDay(now:number):Promise<DeviceDay[]>;
 /** Memory adapter only: the linked device count the account list shows. PostgreSQL joins it in the page query. */
 linkedDevices?(accountId:string):number;
}
export const DAY_MS = 86_400_000;
/** Current records in the inclusive rolling window; future timestamps never count. */
export const inWindow = (created:number, now:number, days:number):boolean => created >= now-days*DAY_MS && created <= now;

export const ADMIN_SERIES_DAYS = 30;
/** Start of the first day of the daily series: today (still running) and the 29 UTC days before it. */
export const seriesStart = (now:number):number => (Math.floor(now / DAY_MS) - ADMIN_SERIES_DAYS + 1) * DAY_MS;
export const seriesDays = (now:number):string[] => Array.from({ length: ADMIN_SERIES_DAYS }, (_, i) => utcDay(seriesStart(now) + i * DAY_MS));
export const utcDay = (at:number):string => new Date(at).toISOString().slice(0, 10);

/** One row per day of the series, zeros where a store reported nothing. */
export function growthDays(now:number, accounts:Array<{ day:string; accounts:number }>, devices:DeviceDay[]):AdminGrowthDay[] {
 return seriesDays(now).map(day => ({
  day,
  accounts: accounts.find(a => a.day === day)?.accounts ?? 0,
  devices: devices.find(d => d.day === day)?.devices ?? 0,
  guestDevices: devices.find(d => d.day === day)?.guestDevices ?? 0,
 }));
}
