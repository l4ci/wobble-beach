import type { VisitMode } from './src/protocol/visit';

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
  };
}

/** Admin-only account activity. Separate from the aggregate-only AdminStats contract. */
export interface AdminAccounts {
  asOf: string;
  accounts: Array<{ accountId: string; lastOnlineAt: string | null }>;
  nextCursor: string | null;
}
