import { iceServersReport } from '../../net/connect-diagnostics';
import { ConnectError, HandshakeError } from '../../net/connect-error';
import type { PeerLink } from '../../net/webrtc';
import { CONNECT_TRANSPORT_REASONS, CONNECT_HANDSHAKE_REASONS, CONNECT_ICE_STATES, CONNECT_GATHERING_STATES,
  CONNECT_CANDIDATE_TYPES, CONNECT_FAILURE_MAX_MS, CONNECT_SUCCESS_PATHS, isConnectReportValue, isConnectReportBuild,
  isConnectFailureReport, isConnectSuccessReport, ROUTES, type ConnectFailureReport, type ConnectSuccessReport } from '@wobble/shared/protocol';
import { requestDeadline } from '../request-deadline';

/** The connect a failure belongs to; the online `Attempt` that owns it holds it. */
export interface ConnectAttempt { started: number; role: ConnectFailureReport['role']; stage: 'transport' | 'handshake'; finished: boolean;
  /** When the negotiation with the other side began (`onNegotiating`) and when the link opened; the success report is their difference. */
  negotiated?: number; linked?: number }

export interface ConnectReportEnv { build(): string; now(): number; signalUrl: string }
/** The HTTP URL of an anonymous report route next to the signalling socket, or null when the signal URL is not a WebSocket URL. */
function reportUrl(route: { path: string }, signalUrl: string): string | null {
  const url = new URL(route.path.slice(1), signalUrl);
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return null;
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
  url.username = ''; url.password = ''; url.search = ''; url.hash = '';
  return url.href;
}
/** Fire and forget: the answer is never read, a failure or a hang (cut at 5 s) is the same no-op, nothing is retried. */
function postReport(route: { method: string }, href: string, body: string): void {
  void requestDeadline(signal => globalThis.fetch(href, { method: route.method, credentials: 'omit',
    referrerPolicy: 'no-referrer', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body, signal }), 5000).catch(() => {});
}

/** Best effort only: never serialize an exception, candidate string, room, profile or full user agent. */
export function sendConnectFailureReport(e: unknown, a: Pick<ConnectAttempt, 'role' | 'stage' | 'started'>, env: ConnectReportEnv): void {
  try {
    const diag = e instanceof ConnectError ? e.diagnostics : undefined;
    const names = <T extends string>(seen: readonly string[], allowed: readonly T[]) => [...new Set(seen.filter(s => isConnectReportValue(s, allowed)))];
    const reason: ConnectFailureReport['reason'] = e instanceof HandshakeError ? `handshake-${isConnectReportValue(e.reason, CONNECT_HANDSHAKE_REASONS) ? e.reason : 'error'}`
      : e instanceof ConnectError && isConnectReportValue(e.reason, CONNECT_TRANSPORT_REASONS) ? (a.stage === 'handshake' && e.reason === 'timeout' ? 'handshake-timeout' : e.reason)
      : `${a.stage}-error`;
    const ua = globalThis.navigator?.userAgent ?? '';
    const browser = /Firefox|FxiOS/i.test(ua) ? 'firefox' : /Chrome|Chromium|CriOS|Edg|OPR/i.test(ua) ? 'chromium' : /Safari/i.test(ua) ? 'safari' : 'other';
    const build = env.build(), elapsed = env.now() - a.started;
    const report: ConnectFailureReport = { reason, role: a.role,
      elapsedMs: Number.isFinite(elapsed) ? Math.max(0, Math.min(CONNECT_FAILURE_MAX_MS, Math.round(elapsed))) : 0,
      ice: names(diag?.ice.map(s => s.state) ?? [], CONNECT_ICE_STATES),
      gathering: names(diag?.gathering.map(s => s.state) ?? [], CONNECT_GATHERING_STATES),
      local: names(diag?.local ?? [], CONNECT_CANDIDATE_TYPES), remote: names(diag?.remote ?? [], CONNECT_CANDIDATE_TYPES),
      build: isConnectReportBuild(build) ? build : 'unknown', browser,
      ...(diag ? { iceServers: iceServersReport(diag) } : {}) };
    if (!isConnectFailureReport(report)) return;
    const href = reportUrl(ROUTES.connectFailure, env.signalUrl);
    // Best effort: the status and body are never read. An older API that rejects the newer report shape (400) is the same no-op as 404, 429 or a network error.
    if (href) postReport(ROUTES.connectFailure, href, JSON.stringify(report));
  } catch { /* Reporting must never change the connection failure or the player's flow. */ }
}

/**
 * One anonymous report per opened link: the path in use and the time from the start of the attempt to the open link, nothing
 * else (no role, build, browser, room, address or id). Fire and forget like the failure report: never awaited, never shown,
 * never retried. A server without the route answers 404, which is a no-op. A path outside host/srflx/prflx/relay sends nothing.
 */
export function reportOpenLink(link: Pick<PeerLink, 'pairType'>, elapsedMs: number, signalUrl: string): void {
  try {
    void link.pairType().then(path => {
      if (!isConnectReportValue(path, CONNECT_SUCCESS_PATHS)) return;
      const report: ConnectSuccessReport = { path, elapsedMs: Number.isFinite(elapsedMs) ? Math.max(0, Math.min(CONNECT_FAILURE_MAX_MS, Math.round(elapsedMs))) : 0 };
      if (!isConnectSuccessReport(report)) return;
      const href = reportUrl(ROUTES.connectSuccess, signalUrl);
      if (href) postReport(ROUTES.connectSuccess, href, JSON.stringify(report));
    }).catch(() => {});
  } catch { /* Reporting must never change the connection or the player's flow. */ }
}
