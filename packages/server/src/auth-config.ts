export interface AuthPolicy {
  origin: string; loginTtlMs: number; idleMs: number; absoluteMs: number;
  requestsPerIp: number; requestsPerAddress: number; confirmPerIp: number; confirmPerToken: number;
  mailPerIpPerHour: number; mailPerIpPerDay: number; mailPerAddressPerHour: number; mailPerAddressPerDay: number; mailGlobalPerHour: number; mailGlobalPerDay: number;
  /** Global caps for mail to addresses without an account, so sign-up traffic cannot use up the caps for existing accounts. */
  mailNewGlobalPerHour: number; mailNewGlobalPerDay: number;
  /** How long the browser that redeemed a login link may retry it when the response was lost. */
  confirmRetryMs: number;
  sessionPerIp: number; sessionPerSession: number; bucketCapacity: number;
  /** Separate capacity for the minute/hour/day mail buckets keyed by address. */
  mailAddressBucketCapacity: number;
  /** Guesses allowed against the sign-in code of one login request; the grant is dead for the code after this many. */
  loginCodeAttempts: number;
}
export function loadAuthPolicy(env: Readonly<Record<string, string | undefined>>): AuthPolicy {
  const origin = env.PUBLIC_ORIGIN || 'https://wobble-beach.gg';
  const parsed = new URL(origin);
  if (parsed.origin !== origin || parsed.protocol !== 'https:') throw new Error('PUBLIC_ORIGIN must be a bare HTTPS origin');
  const bounded = (name: string, fallback: number, max: number): number => {
    const raw = env[name]; const n = raw === undefined || raw === '' ? fallback : Number(raw);
    if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new Error(`${name} must be an integer in 1..${max}`);
    return n;
  };
  const out: AuthPolicy = { origin,
    loginTtlMs: bounded('AUTH_LOGIN_TTL_MS', 900000, 3600000), idleMs: bounded('AUTH_IDLE_MS', 604800000, 2592000000),
    absoluteMs: bounded('AUTH_ABSOLUTE_MS', 2592000000, 7776000000),
    requestsPerIp: bounded('AUTH_REQUESTS_PER_IP', 10, 1000), requestsPerAddress: bounded('AUTH_REQUESTS_PER_ADDRESS', 3, 100),
    confirmPerIp: bounded('AUTH_CONFIRM_PER_IP', 30, 1000), confirmPerToken: bounded('AUTH_CONFIRM_PER_TOKEN', 5, 100),
    mailPerIpPerHour: bounded('AUTH_MAIL_PER_IP_PER_HOUR', 30, 10000), mailPerIpPerDay: bounded('AUTH_MAIL_PER_IP_PER_DAY', 100, 100000),
    mailPerAddressPerHour: bounded('AUTH_MAIL_PER_ADDRESS_PER_HOUR', 10, 1000), mailPerAddressPerDay: bounded('AUTH_MAIL_PER_ADDRESS_PER_DAY', 20, 10000),
    mailGlobalPerHour: bounded('AUTH_MAIL_GLOBAL_PER_HOUR', 500, 1000000), mailGlobalPerDay: bounded('AUTH_MAIL_GLOBAL_PER_DAY', 2000, 10000000),
    mailNewGlobalPerHour: bounded('AUTH_MAIL_NEW_GLOBAL_PER_HOUR', 500, 1000000), mailNewGlobalPerDay: bounded('AUTH_MAIL_NEW_GLOBAL_PER_DAY', 2000, 10000000),
    confirmRetryMs: bounded('AUTH_CONFIRM_RETRY_MS', 120000, 600000),
    sessionPerIp: bounded('AUTH_SESSION_PER_IP', 120, 10000), sessionPerSession: bounded('AUTH_SESSION_PER_SESSION', 60, 10000),
    bucketCapacity: bounded('AUTH_BUCKET_CAPACITY', 10000, 1000000),
    mailAddressBucketCapacity: bounded('AUTH_MAIL_ADDRESS_BUCKET_CAPACITY', 10000, 1000000),
    loginCodeAttempts: bounded('AUTH_LOGIN_CODE_ATTEMPTS', 5, 20) };
  if (out.idleMs > out.absoluteMs) throw new Error('AUTH_IDLE_MS must not exceed AUTH_ABSOLUTE_MS');
  return out;
}
