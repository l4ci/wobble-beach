import type { AdminBotDay, AdminGrowthDay, AdminStats } from '@wobble/shared';
export type StoredAdminStats = Pick<AdminStats, 'devices' | 'storage'>;
export type DeviceDay = Omit<AdminGrowthDay, 'accounts'>;
export interface AdminStore {
 stats(now:number):Promise<StoredAdminStats>;
 /** New active devices per UTC day of the series up to `now`; days without one are absent. */
 devicesPerDay(now:number):Promise<DeviceDay[]>;
 /**
  * Verified `mode: 'bot'` tickets of live accounts per UTC day of verification in the series up to `now`, by the bot's (side 1)
  * personality (absent: `classic`) and level (#2159). Only groups with a match.
  */
 botMatchesPerDay(now:number):Promise<AdminBotDay[]>;
}
export const DAY_MS = 86_400_000;
/** Current records in the inclusive rolling window; future timestamps never count. */
export const inWindow = (created:number, now:number, days:number):boolean => created >= now-days*DAY_MS && created <= now;

export const ADMIN_SERIES_DAYS = 30;
/** Start of the first day of the daily series: today (still running) and the 29 UTC days before it. */
export const seriesStart = (now:number):number => (Math.floor(now / DAY_MS) - ADMIN_SERIES_DAYS + 1) * DAY_MS;
export const seriesDays = (now:number):string[] => Array.from({ length: ADMIN_SERIES_DAYS }, (_, i) => utcDay(seriesStart(now) + i * DAY_MS));
export const utcDay = (at:number):string => new Date(at).toISOString().slice(0, 10);

/**
 * Registrations are first activations, read from the accounts table like `accounts.new7Days` and `growth` (#2488): one number,
 * one source, the same rolling windows and UTC days. The client `registered` visit event is visit context only and never counts.
 */
export function withRegistrations(tracking:NonNullable<AdminStats['tracking']>, accounts:AdminStats['accounts'], perDay:Array<{ day:string; accounts:number }>):NonNullable<AdminStats['tracking']> {
 if (tracking.coverage !== 'recorded') return tracking;
 const windows = { 7: accounts.new7Days, 30: accounts.new30Days };
 return {
  ...tracking,
  periods: tracking.periods.map(p => ({ ...p, registrations: windows[p.days] })),
  ...(tracking.daily ? { daily: { ...tracking.daily, days: tracking.daily.days.map(d => ({ ...d, registrations: perDay.find(a => a.day === d.day)?.accounts ?? 0 })) } } : {}),
 };
}

/** One row per day of the series, zeros where a store reported nothing. */
export function growthDays(now:number, accounts:Array<{ day:string; accounts:number }>, devices:DeviceDay[]):AdminGrowthDay[] {
 return seriesDays(now).map(day => ({
  day,
  accounts: accounts.find(a => a.day === day)?.accounts ?? 0,
  devices: devices.find(d => d.day === day)?.devices ?? 0,
  guestDevices: devices.find(d => d.day === day)?.guestDevices ?? 0,
 }));
}
