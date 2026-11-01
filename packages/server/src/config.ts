/** Server limits. Defaults per the #10 plan; every value is overridable via env. */
export interface Limits {
  /** Max request body in bytes (413 above). */
  bodyBytes: number;
  /** Max docs in one POST /sync (413 above). */
  maxDocsPerPush: number;
  /** Requests per device per minute on /sync (429 above). */
  requestsPerMinute: number;
  /** POST /devices per IP per hour (429 above). */
  devicesPerHourPerIp: number;
}

export const DEFAULT_LIMITS: Limits = { bodyBytes: 64 * 1024, maxDocsPerPush: 200, requestsPerMinute: 60, devicesPerHourPerIp: 10 };

const ENV_NAMES: Record<keyof Limits, string> = {
  bodyBytes: 'BODY_LIMIT_BYTES',
  maxDocsPerPush: 'MAX_DOCS_PER_PUSH',
  requestsPerMinute: 'RATE_PER_MINUTE',
  devicesPerHourPerIp: 'DEVICES_PER_HOUR_PER_IP',
};

export function loadLimits(env: Readonly<Record<string, string | undefined>>): Limits {
  const out = { ...DEFAULT_LIMITS };
  for (const k of Object.keys(ENV_NAMES) as (keyof Limits)[]) {
    const raw = env[ENV_NAMES[k]];
    if (raw === undefined || raw === '') continue;
    const n = Number(raw);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`${ENV_NAMES[k]} must be a positive integer, got "${raw}"`);
    out[k] = n;
  }
  return out;
}
