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
  /** Documents (tombstones included) one device may keep (507 above). */
  maxDocsPerDevice: number;
  /** Stored bytes (keys plus bodies) one device may keep (507 above). */
  maxBytesPerDevice: number;
  /** Devices in total; registration is refused (507) beyond it. Bounds the whole database: devices x bytes per device. */
  maxDevices: number;
}

export const DEFAULT_LIMITS: Limits = { bodyBytes: 64 * 1024, maxDocsPerPush: 200, requestsPerMinute: 60, devicesPerHourPerIp: 10,
  maxDocsPerDevice: 500, maxBytesPerDevice: 1024 * 1024, maxDevices: 50_000,
};

const ENV_NAMES: Record<keyof Limits, string> = {
  bodyBytes: 'BODY_LIMIT_BYTES',
  maxDocsPerPush: 'MAX_DOCS_PER_PUSH',
  requestsPerMinute: 'RATE_PER_MINUTE',
  devicesPerHourPerIp: 'DEVICES_PER_HOUR_PER_IP',
  maxDocsPerDevice: 'MAX_DOCS_PER_DEVICE',
  maxBytesPerDevice: 'MAX_BYTES_PER_DEVICE',
  maxDevices: 'MAX_DEVICES',
};

/** `PORT` as a TCP port (1–65535), default 3000; anything else is a startup error, not a silent NaN. */
export function loadPort(env: Readonly<Record<string, string | undefined>>): number {
  const raw = env.PORT;
  if (raw === undefined || raw === '') return 3000;
  const n = Number(raw);
  if (!/^[0-9]+$/.test(raw) || !Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`PORT must be an integer in 1..65535, got "${raw}"`);
  return n;
}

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
