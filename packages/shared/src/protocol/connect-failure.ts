/** Anonymous HTTP report contract. No peer text, identifiers or request metadata belongs on this wire. */
export const CONNECT_TRANSPORT_REASONS = ['timeout', 'ice-failed', 'not-found', 'full', 'signaling-closed', 'peer-left', 'queue-full', 'room-expired'] as const;
export const CONNECT_HANDSHAKE_REASONS = ['version', 'invalid', 'closed'] as const;
export const CONNECT_ICE_STATES = ['new', 'checking', 'connected', 'completed', 'disconnected', 'failed', 'closed'] as const;
export const CONNECT_GATHERING_STATES = ['new', 'gathering', 'complete'] as const;
export const CONNECT_CANDIDATE_TYPES = ['host', 'srflx', 'prflx', 'relay', 'mdns', 'unknown'] as const;
export const CONNECT_FAILURE_MAX_MS = 86_400_000;
const roles = ['host', 'guest', 'quick'] as const;
const browsers = ['chromium', 'firefox', 'safari', 'other'] as const;
const reasons = [...CONNECT_TRANSPORT_REASONS, ...CONNECT_HANDSHAKE_REASONS.map(r => `handshake-${r}` as const),
  'handshake-timeout', 'transport-error', 'handshake-error'] as const;

export interface ConnectFailureReport {
  reason: typeof reasons[number];
  role: typeof roles[number];
  elapsedMs: number;
  ice: (typeof CONNECT_ICE_STATES[number])[];
  gathering: (typeof CONNECT_GATHERING_STATES[number])[];
  local: (typeof CONNECT_CANDIDATE_TYPES[number])[];
  remote: (typeof CONNECT_CANDIDATE_TYPES[number])[];
  build: string;
  browser: typeof browsers[number];
  iceServers?: string;
}

export function isConnectReportValue<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

export const isConnectReportBuild = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:[a-f0-9]{12}|unknown)$/.test(value);

export interface ConnectIceSummary {
  stun: number;
  turn: number;
  source: 'api' | 'signal' | 'fallback';
  localRelays: number;
  remoteRelays: number;
}

/** Sanitize even runtime-cast diagnostics: interpolation must never copy peer strings. */
export function formatConnectIceSummary(i: ConnectIceSummary): string {
  const count = (n: number) => typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(99, Math.floor(n))) : 0;
  const turn = count(i.turn), source = i.source === 'api' || i.source === 'signal' ? i.source : 'fallback';
  return `stun x${count(i.stun)}, ${turn ? `turn x${turn}` : 'turn unavailable'} (${source}); relay local ${count(i.localRelays)}, remote ${count(i.remoteRelays)}`;
}

const isConnectIceSummary = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 64
  && /^stun x[0-9]{1,2}, (?:turn x[0-9]{1,2}|turn unavailable) \((?:api|signal|fallback)\); relay local [0-9]{1,2}, remote [0-9]{1,2}$/.test(value);

export function isConnectFailureReport(value: unknown): value is ConnectFailureReport {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = ['reason', 'role', 'elapsedMs', 'ice', 'gathering', 'local', 'remote', 'build', 'browser'];
  const names = (x: unknown, allowed: readonly string[]) => Array.isArray(x) && x.length <= allowed.length
    && new Set(x).size === x.length && x.every(s => isConnectReportValue(s, allowed));
  return Object.keys(v).every(k => keys.includes(k) || k === 'iceServers') && keys.every(k => Object.hasOwn(v, k))
    && (!Object.hasOwn(v, 'iceServers') || isConnectIceSummary(v.iceServers))
    && isConnectReportValue(v.reason, reasons) && isConnectReportValue(v.role, roles)
    && typeof v.elapsedMs === 'number' && Number.isInteger(v.elapsedMs) && v.elapsedMs >= 0 && v.elapsedMs <= CONNECT_FAILURE_MAX_MS
    && names(v.ice, CONNECT_ICE_STATES) && names(v.gathering, CONNECT_GATHERING_STATES)
    && names(v.local, CONNECT_CANDIDATE_TYPES) && names(v.remote, CONNECT_CANDIDATE_TYPES)
    && isConnectReportBuild(v.build) && isConnectReportValue(v.browser, browsers);
}
