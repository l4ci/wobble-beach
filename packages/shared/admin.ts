/** Server aggregates only. No account/device identifiers or private save contents. */
export interface AdminStats {
  asOf: string;
  accounts: { total: number; new7Days: number; new30Days: number; unknownCreatedAt: number };
  devices: { guests: number; new7Days: number; new30Days: number };
  storage: {
    databaseBytes: number | null;
    documents: number; tombstones: number; documentBytes: number;
    accountDocuments: number; accountDocumentBytes: number;
    snapshots: number; snapshotBytes: number;
  };
  rooms?: {
    current: number;
    scope: 'instance';
    since: string | null;
    coverage: 'complete' | 'incomplete' | 'unavailable';
    days: Array<{ day: string; code: number | null; quick: number | null; coverage: 'complete' | 'incomplete' | 'uninstrumented' | 'unavailable' }>;
  };
}
