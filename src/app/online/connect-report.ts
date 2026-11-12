import { iceServersReport } from '../../net/connect-diagnostics';
import { HandshakeError } from '../../net/handshake';
import { ConnectError } from '../../net/webrtc';
import { CONNECT_TRANSPORT_REASONS, CONNECT_HANDSHAKE_REASONS, CONNECT_ICE_STATES, CONNECT_GATHERING_STATES,
  CONNECT_CANDIDATE_TYPES, CONNECT_FAILURE_MAX_MS, isConnectReportValue, isConnectReportBuild,
  isConnectFailureReport, ROUTES, type ConnectFailureReport } from '@wobble/shared/protocol';
import { requestDeadline } from '../request-deadline';
import type { Attempt } from './attempt';

/** The attempt a failure belongs to. */
export interface ConnectAttempt { owner: Attempt; started: number; role: ConnectFailureReport['role']; stage: 'transport' | 'handshake'; finished: boolean }

export interface ConnectReportEnv { build(): string; now(): number; signalUrl: string }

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
    const body = JSON.stringify(report);
    const url = new URL(ROUTES.connectFailure.path.slice(1), env.signalUrl);
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return;
    url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
    url.username = ''; url.password = ''; url.search = ''; url.hash = '';
    // Best effort: the status and body are never read. An older API that rejects the newer report shape (400) is the same no-op as 404, 429 or a network error.
    void requestDeadline(signal => globalThis.fetch(url.href, { method: ROUTES.connectFailure.method, credentials: 'omit',
      referrerPolicy: 'no-referrer', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body, signal }), 5000).catch(() => {});
  } catch { /* Reporting must never change the connection failure or the player's flow. */ }
}
