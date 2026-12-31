import { validVapidKeys, type VapidKeys } from './web-push';
import { envInt, envInts } from './env-int';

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
  /** WebSocket connections to /signal per IP per minute (429 above). */
  signalConnectsPerMinutePerIp: number;
  /** Messages one /signal connection may send per minute (the socket closes above). */
  signalMessagesPerMinute: number;
  /** Bytes one /signal connection may send per minute. */
  signalBytesPerMinute: number;
  /** Messages all /signal connections of one IP may send per minute. */
  signalMessagesPerMinutePerIp: number;
  /** Bytes all /signal connections of one IP may send per minute. */
  signalBytesPerMinutePerIp: number;
  /** `join` attempts one /signal connection may make per minute, successful or not (a guessing budget for room codes). */
  signalJoinsPerMinute: number;
  /** `join` and `quick` attempts all /signal connections of one IP may make per minute (opening more sockets adds nothing). */
  signalJoinsPerMinutePerIp: number;
  /** `GET /preview` requests per IP per minute (429 above); it names the host of a live room code, so it is a second guessing oracle. */
  previewPerMinutePerIp: number;
  /** Distinct build ids that may wait in the quick-match queue at once (`queue-full` above). */
  signalQuickKeys: number;
  /** Quick-match listings one IP may hold at once (`queue-full` beyond it). */
  signalQuickPerIp: number;
  /** Documents (tombstones included) one device may keep (507 above). */
  maxDocsPerDevice: number;
  /** Stored bytes (keys plus bodies) one device may keep (507 above). */
  maxBytesPerDevice: number;
  /** Devices in total; registration is refused (507) beyond it. Bounds the whole database: devices x bytes per device. */
  maxDevices: number;
  /** Days of inactivity after which an anonymous device and its documents are deleted (account-linked devices are exempt). */
  unusedDeviceDays: number;
  /** Bytes of shared replays (`POST /replays/share`) kept in total, expired rows not yet purged included; a share beyond it gets 507. */
  maxSharedBytes: number;
  /** Bytes of shared replays one client address may upload per 24 hours (429 above). */
  shareBytesPerDayPerIp: number;
  /** Open /signal sockets one IPv4 address or IPv6 /56 may hold at once; a lower cap applies under global pressure. */
  signalSocketsPerIp: number;
  /** Open /signal sockets in total (the next upgrade gets 429 until one closes). */
  signalSocketsTotal: number;
}

export const DEFAULT_LIMITS: Limits = { bodyBytes: 64 * 1024, maxDocsPerPush: 200, requestsPerMinute: 60, devicesPerHourPerIp: 10, signalConnectsPerMinutePerIp: 20,
  signalMessagesPerMinute: 300, signalBytesPerMinute: 512 * 1024, signalMessagesPerMinutePerIp: 1200, signalBytesPerMinutePerIp: 2 * 1024 * 1024, signalJoinsPerMinute: 10, signalJoinsPerMinutePerIp: 30, previewPerMinutePerIp: 10, signalQuickKeys: 64, signalQuickPerIp: 2,
  maxDocsPerDevice: 500, maxBytesPerDevice: 1024 * 1024, maxDevices: 50_000, unusedDeviceDays: 30,
  maxSharedBytes: 256 * 1024 * 1024, shareBytesPerDayPerIp: 16 * 1024 * 1024,
  signalSocketsPerIp: 50, signalSocketsTotal: 2000,
};

const ENV_NAMES: Record<keyof Limits, string> = {
  bodyBytes: 'BODY_LIMIT_BYTES',
  maxDocsPerPush: 'MAX_DOCS_PER_PUSH',
  requestsPerMinute: 'RATE_PER_MINUTE',
  devicesPerHourPerIp: 'DEVICES_PER_HOUR_PER_IP',
  signalConnectsPerMinutePerIp: 'SIGNAL_CONNECTS_PER_MINUTE_PER_IP',
  signalMessagesPerMinute: 'SIGNAL_MESSAGES_PER_MINUTE',
  signalBytesPerMinute: 'SIGNAL_BYTES_PER_MINUTE',
  signalMessagesPerMinutePerIp: 'SIGNAL_MESSAGES_PER_MINUTE_PER_IP',
  signalBytesPerMinutePerIp: 'SIGNAL_BYTES_PER_MINUTE_PER_IP',
  signalJoinsPerMinute: 'SIGNAL_JOINS_PER_MINUTE',
  signalJoinsPerMinutePerIp: 'SIGNAL_JOINS_PER_MINUTE_PER_IP',
  previewPerMinutePerIp: 'PREVIEW_PER_MINUTE_PER_IP',
  signalQuickKeys: 'SIGNAL_QUICK_KEYS',
  signalQuickPerIp: 'SIGNAL_QUICK_PER_IP',
  maxDocsPerDevice: 'MAX_DOCS_PER_DEVICE',
  maxBytesPerDevice: 'MAX_BYTES_PER_DEVICE',
  maxDevices: 'MAX_DEVICES',
  unusedDeviceDays: 'UNUSED_DEVICE_DAYS',
  maxSharedBytes: 'MAX_SHARED_BYTES',
  shareBytesPerDayPerIp: 'SHARE_BYTES_PER_DAY_PER_IP',
  signalSocketsPerIp: 'SIGNAL_SOCKETS_PER_IP',
  signalSocketsTotal: 'SIGNAL_SOCKETS_TOTAL',
};

/** Additional POST /devices budget per IPv4 /24 or IPv6 /48 per 24-hour window. */
export const DEVICE_REGISTRATIONS_PER_NETWORK_PER_DAY = 1000;

/** Queued output a /signal socket may hold; a reader that falls further behind is disconnected. */
export const SIGNAL_MAX_BUFFERED_BYTES = 256 * 1024;

/** At this fraction of the global socket limit, upgrades use the pressure per-address cap. Existing sockets stay open. */
export const SIGNAL_SOCKET_HIGH_WATER_RATIO = 0.8;
/** Open sockets one address may hold when the global pool is at its high-water mark. The ordinary cap still applies if lower. */
export const SIGNAL_SOCKET_PRESSURE_PER_IP = 2;

/** How often the server pings every /signal socket. A socket that did not answer (pong or any message) since the previous ping is terminated. */
export const SIGNAL_PING_MS = 10_000;

/** Idle lifetime of lone rooms, paired lobbies and roomless sockets. Paired running matches are exempt. */
export { SIGNAL_IDLE_MS } from '@wobble/shared';

/**
 * Lifetime of a TURN REST credential. An address reuses its credential while at least half its lifetime remains.
 * coturn checks the expiry when it looks up the key (a new allocation); a Refresh on the
 * same session reuses the stored key, so a running relayed match is not cut after expiry. Credential expiry does not reclaim an existing allocation.
 */
export const TURN_TTL_SECONDS = 300;
/**
 * Max credential requests served per address per rolling hour (#2889); expiry and departure never refund one. Two players behind one address
 * who play 15 matches an hour have 8 requests each per match: the pairing, plus every reconnect or reload of either side.
 * New usernames need no limit of their own: an address reuses its live one for half its lifetime (at most 25 per hour), and all of them
 * share one coturn quota identity, so requests never add relay allocations.
 */
export const TURN_REQUESTS_PER_ADDRESS = 240;
/** Max distinct addresses (coturn quota identities) holding an unexpired username. coturn allows 2 allocations per identity,
 * so 100 addresses fill its 200 allocations; fewer cannot, however often they renew. */
export const TURN_ADDRESSES_TOTAL = 100;
/** Max distinct addresses of one IPv6 /56 among them; a budget address is a /64. Mobile carriers can put unrelated customers into one /56,
 * so 20 leaves them room. An IPv4 address is a network of its own. */
export const TURN_ADDRESSES_PER_NETWORK = 20;
/** coturn --total-quota. The relay is full at this many live allocations, whatever the credential ledger says. */
export const TURN_RELAY_ALLOCATIONS_MAX = 200;
/** The request budget remains hourly even after short-lived credentials expire. */
export const TURN_ADDRESS_WINDOW_MS = 60 * 60_000;
/** Pairing alone must persist this long; a server-relayed signal establishes an early handshake. */
export const TURN_PAIR_MIN_MS = 10_000;

/** Economy reads (#1346) per minute per address: a client reads at start, sign-in, profile switch and after a match. */
export const ECONOMY_READS_PER_MINUTE = 30;
export const ECONOMY_RATE_WINDOW = '1 minute';

/** `endpoint`: tests name a local double; there is no setting for it. */
export interface CloudflareTurnKey { keyId: string; keySecret: string; endpoint?: string }
export interface TurnConfig { urls: readonly string[]; secret: string; /** coturn Prometheus endpoint (`--prometheus`); unset = ledger only. */ metricsUrl?: string; /** Set: Cloudflare is the relay (#3004), `secret` is empty. */ cloudflare?: CloudflareTurnKey; /** With Cloudflare: our own relay, when it is set up too. */ fallback?: TurnConfig }

/**
 * Cloudflare's relay (#3004): UDP first, and TLS on 443 for networks that block UDP. Only two of the addresses it offers, because a browser
 * asks each one before every match; browsers refuse port 53.
 */
const CLOUDFLARE_TURN_URLS = ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'] as const;
const CLOUDFLARE_STUN_URLS = ['stun:stun.cloudflare.com:3478'] as const;
/**
 * Lifetime of an access from Cloudflare, and the least that is left when a player gets it. Cloudflare cuts a running connection when its
 * access runs out (coturn does not), so what is left must cover the longest match, three hours (`MATCH_LOG_TICKS`). The server ends an
 * access `TURN_TTL_SECONDS` after its last seat, long before that.
 */
export const CLOUDFLARE_TTL_SECONDS = 6 * 3600;
export const CLOUDFLARE_REUSE_SECONDS = 3 * 3600;
/** Accesses kept ready while anyone is in a room: two matches that start together. */
export const CLOUDFLARE_SPARES = 4;

/**
 * Seats with relay access at the same time: in total, per client address (an IPv4 address or an IPv6 /64) and per network (an IPv6 /56). A seat is
 * one player in one match. Ten matches behind one address suit a school: six hours on 22 days a month are 238 GB, and 333 GB for a network.
 */
export const TURN_SEATS_TOTAL = 200;
export const TURN_SEATS_PER_ADDRESS = 20;
export const TURN_SEATS_PER_NETWORK = 28;
/** Hold time of a seat after its room lost both players. */
export const SEAT_HOLD_MS = 15 * 60_000;

/**
 * Relay access stops at this sum for a calendar month (`relay-budget.ts`). Cloudflare's free amount is 1,000 GB a month, and its billing month may
 * start on any day, so it can hold parts of two calendar months: twice this limit and twice the traffic of all seats still running at the stop stays below it.
 */
export const RELAY_BUDGET_BYTES = 350e9;
/** What the relay sends to one player: 15.7 kB/s measured at the peak (docs/deploy.md), plus the relay's own headers and a margin. */
export const RELAY_BYTES_PER_SECOND = 25_000;

/** `TURN_PROVIDER`: which relay and STUN server players use. Unset is `own` (coturn). Anything else is a startup error. */
function usesCloudflare(env: Readonly<Record<string, string | undefined>>): boolean {
  const value = env.TURN_PROVIDER?.trim().toLowerCase() ?? '';
  if (!['', 'own', 'cloudflare'].includes(value)) throw new Error('TURN_PROVIDER must be own or cloudflare');
  return value === 'cloudflare';
}

/** A missing key does not stop the API: direct matches go on, and `/healthz` says `relay: 'failing'`. A malformed one does; the message never echoes it. */
function loadCloudflareKey(env: Readonly<Record<string, string | undefined>>): CloudflareTurnKey {
  const keyId = env.CLOUDFLARE_TURN_KEY_ID?.trim() ?? '', keySecret = env.CLOUDFLARE_TURN_KEY_SECRET?.trim() ?? '';
  if (!/^[\w-]{0,128}$/.test(keyId)) throw new Error('CLOUDFLARE_TURN_KEY_ID must be letters, digits, - and _');
  if (!/^[\w.~+/=-]{0,512}$/.test(keySecret)) throw new Error('CLOUDFLARE_TURN_KEY_SECRET must be one token without spaces');
  return { keyId, keySecret };
}

/** `scheme:host` or `scheme:host:port` as a browser reads it: at most 128 characters, a port of 1 to 65535, nothing after it. */
function isIceAddress(url: string, scheme: 'stun' | 'turn'): boolean {
  if (url.length > 128 || !new RegExp(`^${scheme}s?:(?:\\[[0-9a-f:]+\\]|[a-z0-9.-]+)(?::[0-9]{1,5})?$`, 'i').test(url)) return false;
  try { return new URL(url.replace(/^[a-z]+:/i, 'http://')).port !== '0'; }
  catch { return false; }
}

/** TURN is optional. Partial configuration disables it; a supplied weak secret or malformed enabled URLs fail at startup. */
export function loadTurnConfig(env: Readonly<Record<string, string | undefined>>): TurnConfig {
  const own = loadOwnRelay(env);
  if (!usesCloudflare(env)) return own;
  return { urls: CLOUDFLARE_TURN_URLS, secret: '', cloudflare: loadCloudflareKey(env), ...(own.secret ? { fallback: own } : {}) };
}

function loadOwnRelay(env: Readonly<Record<string, string | undefined>>): TurnConfig {
  const secret = env.TURN_SECRET ?? '';
  // Checked before the URLs so a weak key never starts silently; the message never echoes the key.
  if (secret && !/^[0-9a-f]{32,}$/i.test(secret)) throw new Error('TURN_SECRET must be at least 32 hexadecimal characters');
  const raw = env.TURN_URLS?.trim() ?? '';
  if (!secret || !raw) return { urls: [], secret: '' };
  const urls = raw.split(',').map(url => url.trim());
  // Bounds keep the entire ICE response below 1 KiB, including credentials and JSON punctuation.
  if (urls.length > 4 || urls.some(url => url.length > 128 || !isIceAddress(url.replace(/\?transport=(?:udp|tcp)$/i, ''), 'turn'))) throw new Error('TURN_URLS must contain 1..4 TURN/TURNS URLs of at most 128 characters');
  const metricsUrl = env.TURN_METRICS_URL?.trim();
  if (metricsUrl && !/^http:\/\/[^\s/]+(?::\d{1,5})?\/metrics$/.test(metricsUrl)) throw new Error('TURN_METRICS_URL must look like http://host:9641/metrics');
  return { urls, secret, ...(metricsUrl ? { metricsUrl } : {}) };
}

/**
 * The STUN addresses every signalling socket hears first (#2935). coturn answers STUN on the port of its relay, so they follow from
 * `TURN_URLS`; with `TURN_PROVIDER=cloudflare` it is Cloudflare's. `STUN_URLS` names others, for example while the relay is switched off. Neither: players connect on local addresses only.
 */
export function loadStunUrls(env: Readonly<Record<string, string | undefined>>): readonly string[] {
  const own = env.STUN_URLS?.trim(), cloudflare = usesCloudflare(env);
  if (!own && cloudflare) return CLOUDFLARE_STUN_URLS;
  if (!own) return [...new Set(loadTurnConfig(env).urls.filter(url => /^turn:/i.test(url)).map(url => url.replace(/^turn:/i, 'stun:').replace(/\?.*$/, '')))];
  const urls = own.split(',').map(url => url.trim());
  if (urls.length > 4 || !urls.every(url => isIceAddress(url, 'stun'))) throw new Error('STUN_URLS must contain 1..4 STUN URLs (stun:host or stun:host:port) of at most 128 characters');
  return urls;
}

/** `PORT` as a TCP port (1–65535), default 3000; anything else is a startup error, not a silent NaN. */
export function loadPort(env: Readonly<Record<string, string | undefined>>): number {
  return envInt(env, 'PORT', { min: 1, max: 65535, fallback: 3000 });
}

/**
 * `SIGNAL_BUILD_IDS`: the build ids of the client builds that are deployed (comma-separated, 12 lowercase hex each).
 * Only these may list in the quick-match queue. Unset means any well-formed id is accepted.
 */
export function loadSignalBuildIds(env: Readonly<Record<string, string | undefined>>): readonly string[] | undefined {
  const raw = env.SIGNAL_BUILD_IDS?.trim();
  if (!raw) return undefined;
  const ids = raw.split(',').map(id => id.trim());
  if (ids.some(id => !/^[0-9a-f]{12}$/.test(id))) throw new Error('SIGNAL_BUILD_IDS must be comma-separated build ids of 12 lowercase hex characters');
  return ids;
}

export function loadLimits(env: Readonly<Record<string, string | undefined>>): Limits {
  // These limits have no upper bound; retain that range while tightening the notation.
  return envInts(env, ENV_NAMES, DEFAULT_LIMITS, () => ({ min: 1, max: Infinity }));
}

/** Postgres pool bounds. Conservative defaults; every value is overridable via env (see docs/deploy.md). */
export interface PoolConfig {
  /** Most clients the pool opens (`PG_POOL_MAX`). */
  max: number;
  /** How long a request waits for a free client before it fails with 503 (`PG_CONNECT_TIMEOUT_MS`). */
  connectionTimeoutMs: number;
  /** Server-side limit for any one statement (`PG_STATEMENT_TIMEOUT_MS`). */
  statementTimeoutMs: number;
  /** How long a login or deletion-link request waits for the deletion-journal lock (`PG_LOCK_TIMEOUT_MS`). */
  lockTimeoutMs: number;
}

export const DEFAULT_POOL_CONFIG: PoolConfig = { max: 10, connectionTimeoutMs: 5_000, statementTimeoutMs: 30_000, lockTimeoutMs: 5_000 };

const POOL_ENV_NAMES: Record<keyof PoolConfig, string> = {
  max: 'PG_POOL_MAX',
  connectionTimeoutMs: 'PG_CONNECT_TIMEOUT_MS',
  statementTimeoutMs: 'PG_STATEMENT_TIMEOUT_MS',
  lockTimeoutMs: 'PG_LOCK_TIMEOUT_MS',
};

export function loadPoolConfig(env: Readonly<Record<string, string | undefined>>): PoolConfig {
  return envInts(env, POOL_ENV_NAMES, DEFAULT_POOL_CONFIG, () => ({ min: 1, max: Number.MAX_SAFE_INTEGER }));
}

/**
 * Match tickets and result verification (#1078, slice 2) are dark: the routes exist only with `MATCH_VERIFY=1`; anything else is off.
 * `economyLive` (#1346): only `ECONOMY_LIVE=1` lets the economy read serve the ledger's numbers; the maintainer sets it at the
 * cutover (#1347). #1445 reads the same switch.
 */
export interface MatchConfig { enabled: boolean; economyLive: boolean }
export const loadMatchConfig = (env: Readonly<Record<string, string | undefined>>): MatchConfig => ({ enabled: env.MATCH_VERIFY === '1', economyLive: env.ECONOMY_LIVE === '1' });

/**
 * Ranked Turbo (#2926) is dark: only `RANKED_TURBO=1` offers it. Off, a pass is always Classic and no reply names a mode. The switch
 * only opens the queue and the replies: a stored Turbo ticket is rated as Turbo either way. Rollback steps: docs/deploy.md.
 */
export const loadRankedTurbo = (env: Readonly<Record<string, string | undefined>>): boolean => env.RANKED_TURBO === '1';

/**
 * Live watching (#2895), on unless `LIVE_WATCH` is `0`, `off` or `false`: then the server asks no player for a match, has no list and no
 * `/watch`, and the client hides the entry. Another value than these and their opposites is a startup error.
 */
export const loadLiveWatch = (env: Readonly<Record<string, string | undefined>>): boolean => onUnlessOff(env, 'LIVE_WATCH');

/** The whole playtest on this server (#2982), on unless `PLAYTEST` is `0`, `off` or `false`: then no search, no room and no vote. */
export const loadPlaytest = (env: Readonly<Record<string, string | undefined>>): boolean => onUnlessOff(env, 'PLAYTEST');
/** Feedback and bug reports (#3096), on unless `FEEDBACK` is `0`, `off` or `false`: then the server takes none and the game shows no form. */
export const loadFeedback = (env: Readonly<Record<string, string | undefined>>): boolean => onUnlessOff(env, 'FEEDBACK');
/** Votes on the playtest (#2982), on unless `PLAYTEST_VOTES` is `0`, `off` or `false`: then the server takes none and the client asks no question. */
export const loadPlaytestVotes = (env: Readonly<Record<string, string | undefined>>): boolean => onUnlessOff(env, 'PLAYTEST_VOTES');

/** Both players of an online match in step (#2925), on unless `CLOCK_ALIGN` is `0`, `off` or `false`: then every client hears `align` off on its signalling socket. */
export const loadClockAlign = (env: Readonly<Record<string, string | undefined>>): boolean => onUnlessOff(env, 'CLOCK_ALIGN');

function onUnlessOff(env: Readonly<Record<string, string | undefined>>, name: string): boolean {
  const value = env[name]?.trim().toLowerCase() ?? '';
  if (['0', 'off', 'false'].includes(value)) return false;
  if (['', '1', 'on', 'true'].includes(value)) return true;
  throw new Error(`${name} must be on or off`);
}

/**
 * The ranked board (#1699): `activeDays` (`LEADERBOARD_ACTIVE_DAYS`) is how long ago the last ranked duel may be for an account to
 * be listed and ranked. The privacy pages name the default of 30; another value needs a text edit there. A regional board shows
 * while its region has more active listed accounts than its threshold: `countryThreshold` (`LEADERBOARD_COUNTRY_THRESHOLD`) and
 * `continentThreshold` (`LEADERBOARD_CONTINENT_THRESHOLD`), separate values (ruling 4), 0 allowed (a board from the first account). The privacy pages name 25.
 */
export interface LeaderboardConfig { activeDays: number; countryThreshold: number; continentThreshold: number }
export const DEFAULT_LEADERBOARD_CONFIG: LeaderboardConfig = { activeDays: 30, countryThreshold: 25, continentThreshold: 25 };
const LEADERBOARD_ENV_NAMES: Record<keyof LeaderboardConfig, string> = {
  activeDays: 'LEADERBOARD_ACTIVE_DAYS', countryThreshold: 'LEADERBOARD_COUNTRY_THRESHOLD', continentThreshold: 'LEADERBOARD_CONTINENT_THRESHOLD',
};
export function loadLeaderboardConfig(env: Readonly<Record<string, string | undefined>>): LeaderboardConfig {
  return envInts(env, LEADERBOARD_ENV_NAMES, DEFAULT_LEADERBOARD_CONFIG, k => ({ min: k === 'activeDays' ? 1 : 0, max: Number.MAX_SAFE_INTEGER }));
}

/**
 * Invite friends (#1703): `gold` (`REFERRAL_GOLD`) is what the server books to each side once the invited account finished
 * `games` (`REFERRAL_GAMES`) verified matches; `ttlDays` (`REFERRAL_TTL_DAYS`) is how long a guest device keeps the first
 * invite code it was sent, counted from the server's time of that send.
 */
export interface ReferralConfig { gold: number; games: number; ttlDays: number }
export const DEFAULT_REFERRAL_CONFIG: ReferralConfig = { gold: 200, games: 3, ttlDays: 30 };
const REFERRAL_ENV_NAMES: Record<keyof ReferralConfig, string> = { gold: 'REFERRAL_GOLD', games: 'REFERRAL_GAMES', ttlDays: 'REFERRAL_TTL_DAYS' };
export function loadReferralConfig(env: Readonly<Record<string, string | undefined>>): ReferralConfig {
  return envInts(env, REFERRAL_ENV_NAMES, DEFAULT_REFERRAL_CONFIG, () => ({ min: 1, max: Number.MAX_SAFE_INTEGER }));
}

/** Web Push keys (#3210). Both empty: no messages. One alone, or two that are not one pair, stops the start. */
export function loadPushKeys(env: Readonly<Record<string, string | undefined>>): VapidKeys | undefined {
  const publicKey = env.PUSH_VAPID_PUBLIC_KEY?.trim() ?? '', privateKey = env.PUSH_VAPID_PRIVATE_KEY?.trim() ?? '';
  if (!publicKey && !privateKey) return undefined;
  if (!validVapidKeys({ publicKey, privateKey })) throw new Error('PUSH_VAPID_PUBLIC_KEY and PUSH_VAPID_PRIVATE_KEY must be one key pair (pnpm -F @wobble/server push:keys)');
  return { publicKey, privateKey };
}
