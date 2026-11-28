import type { VisitMode } from './src/protocol/visit';

/** One UTC day of recorded visit activity. */
export interface AdminVisitDay {
  day: string;
  visits: number;
  directVisits: number;
  matches: Record<VisitMode, number>;
  registrations: number;
}

/** One UTC day of new records. `devices` counts every new device, `guestDevices` only those without an account. */
export interface AdminGrowthDay {
  day: string;
  accounts: number;
  devices: number;
  guestDevices: number;
}

/** Server aggregates only. No account/device identifiers or private save contents. */
export interface AdminStats {
  asOf: string;
  accounts: { total: number; new7Days: number; new30Days: number; unknownCreatedAt: number };
  devices: { guests: number; new7Days: number; new30Days: number };
  storage: {
    databaseBytes: number | null;
    documents: number; tombstones: number; documentBytes: number;
    accountDocuments: number; accountDocumentBytes: number;
  };
  rooms?: {
    current: number;
    scope: 'instance';
    since: string | null;
    coverage: 'complete' | 'incomplete' | 'unavailable';
    days: Array<{ day: string; code: number | null; quick: number | null; coverage: 'complete' | 'incomplete' | 'uninstrumented' | 'unavailable' }>;
  };
  /** Optional for older servers. Recorded counts are lower bounds, not unique people or P2P sessions. */
  tracking?: { coverage: 'unavailable' } | {
    coverage: 'recorded';
    live: {
      windowSeconds: number;
      visitors: number;
      matches: Record<VisitMode, number> & { total: number };
    };
    periods: Array<{
      days: 7 | 30;
      from: string;
      to: string;
      visits: number;
      directVisits: number;
      referrers: Array<{ host: string; visits: number }>;
      matches: Record<VisitMode, number>;
      registrations: number;
    }>;
    /**
     * Optional for older servers. The last 30 UTC days, oldest first; the last day is still running. These are calendar
     * days, `periods` are rolling windows: a sum of rows leaves out the part of the window before its first day.
     * `since` is the first day with recorded data (null: none); earlier rows are zero because nothing was recorded.
     */
    daily?: { window: 'utc-days'; since: string | null; days: AdminVisitDay[] };
  };
  /** Optional for older servers. New records per UTC day, as `daily`; accounts of unknown creation date are in no day. */
  growth?: { window: 'utc-days'; days: AdminGrowthDay[] };
}

/** Admin-only account activity. Separate from the aggregate-only AdminStats contract. */
export interface AdminAccounts {
  asOf: string;
  /** `deviceCount`: linked devices that are not revoked or pending deletion. Optional for older servers. */
  accounts: Array<{ accountId: string; lastOnlineAt: string | null; deviceCount?: number }>;
  nextCursor: string | null;
}
