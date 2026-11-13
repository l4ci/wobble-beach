import type { IceServer } from '../config/net';
import { formatConnectIceSummary, type CONNECT_CANDIDATE_TYPES, type ConnectIceSummary } from '@wobble/shared/protocol';
/** What a connect attempt saw, for the console only. Never holds addresses or candidate strings, just their types. */

export type SeenCandidateType = typeof CONNECT_CANDIDATE_TYPES[number];

export interface StateStep { state: string; atMs: number }

export interface ConnectDiagnostics {
  /** Coarse count of STUN and TURN servers offered, and whether they came from signaling, the legacy API or the built-in fallback. */
  servers: Pick<ConnectIceSummary, 'stun' | 'turn' | 'source'>;
  /** ICE connection state changes, each with the ms since the attempt started. */
  ice: StateStep[];
  /** ICE gathering state changes, each with the ms since the attempt started. */
  gathering: StateStep[];
  local: SeenCandidateType[];
  remote: SeenCandidateType[];
}

export interface ConnectSummaryInput extends ConnectDiagnostics {
  reason: string;
  role: string;
  elapsedMs: number;
}

export function newDiagnostics(servers: readonly IceServer[] = [], source: 'api' | 'signal' | 'fallback' = 'fallback'): ConnectDiagnostics {
  const offered = (scheme: RegExp) => servers.filter(s => (Array.isArray(s.urls) ? s.urls : [s.urls]).some(url => scheme.test(url))).length;
  return { servers: { stun: offered(/^stuns?:/i), turn: offered(/^turns?:/i), source }, ice: [], gathering: [], local: [], remote: [] };
}

/** Compact allowlisted report, at most 64 characters; never includes URLs, credentials or usernames. */
export function iceServersReport(i: ConnectDiagnostics): string {
  return formatConnectIceSummary({ stun: i.servers.stun, turn: i.servers.turn, source: i.servers.source,
    localRelays: i.local.filter(t => t === 'relay').length, remoteRelays: i.remote.filter(t => t === 'relay').length });
}

/**
 * Type of an ICE candidate line (`candidate:… <addr> <port> typ srflx …`). A host candidate whose address ends in `.local`
 * is an mDNS-obfuscated one. Reads the type and the shape of the address only; nothing of the line is kept.
 */
export function candidateTypeOf(line: unknown): SeenCandidateType {
  if (typeof line !== 'string') return 'unknown';
  const parts = line.trim().split(/\s+/);
  const at = parts.indexOf('typ');
  const typ = at < 0 ? undefined : parts[at + 1];
  if (typ === 'host') return parts[4]?.endsWith('.local') ? 'mdns' : 'host';
  return typ === 'srflx' || typ === 'prflx' || typ === 'relay' ? typ : 'unknown';
}

const tally = (types: readonly SeenCandidateType[]): string => {
  if (types.length === 0) return 'none';
  const counts = new Map<string, number>();
  for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([t, n]) => `${t} x${n}`).join(', ');
};
const steps = (log: readonly StateStep[]): string =>
  log.length === 0 ? 'none' : log.map(s => `${s.state} @${Math.round(s.atMs)}ms`).join(' -> ');

/** Heading and detail lines of the one console group a failed attempt writes. */
export function summarizeConnectFailure(i: ConnectSummaryInput): { title: string; lines: string[] } {
  return {
    title: `[net] connect failed: ${i.reason} (${i.role}, ${Math.round(i.elapsedMs)} ms)`,
    lines: [
      `ice connection: ${steps(i.ice)}`,
      `ice gathering: ${steps(i.gathering)}`,
      `local candidates: ${tally(i.local)}`,
      `remote candidates: ${tally(i.remote)}`,
      `ice servers: ${iceServersReport(i).replace('; relay local ', '; relay candidates: local ')}`,
    ],
  };
}

/** Logged once the handshake has run, when the selected pair is final (not at channel open, where it may be provisional). */
export const summarizeConnectSuccess = (role: string, pair: string): string =>
  `[net] connected (${role}), candidate pair: ${pair}`;

export function logConnectFailure(i: ConnectSummaryInput): void {
  const { title, lines } = summarizeConnectFailure(i);
  console.groupCollapsed(title);
  for (const l of lines) console.info(l);
  console.groupEnd();
}
