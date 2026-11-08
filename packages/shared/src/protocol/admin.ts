import type { AdminStats } from '../../admin';

/** The fields the admin screen reads unconditionally; `rooms` is optional on the wire. */
export const isAdminStats = (v: unknown): v is AdminStats => {
  const s = v as Partial<AdminStats> | null;
  return !!s && typeof s.asOf === 'string' && !!s.accounts && !!s.devices && !!s.storage;
};
