/**
 * Anonymous visit message. The visit id lives in page memory only and dies with the page load; no cookie, no storage,
 * no timestamps (the server clock stamps everything). Kinds and modes are closed lists: a new public value is a contract change.
 */
export const VISIT_EVENT_KINDS = ['match-start', 'match-end', 'registered'] as const;
/** Mirrors the client's game modes under public names: `bot` (player vs bot) is `solo`. */
export const VISIT_MODES = ['solo', '2p', 'bots', 'tournament', 'online'] as const;
/** Events in one message. The client queues more and sends them with later messages. */
export const VISIT_MAX_EVENTS_PER_MESSAGE = 8;
/** Highest `seq` the server accepts for one visit. */
export const VISIT_MAX_SEQ = 200;
export const VISIT_MAX_HOST = 253;
export const VISIT_MAX_PATH = 200;
/** Longest path the guard accepts on the wire; the server shortens it to `VISIT_MAX_PATH` after dropping query and fragment. */
export const VISIT_MAX_WIRE_PATH = 512;
export const VISIT_BODY_BYTES = 1024;

export type VisitEventKind = typeof VISIT_EVENT_KINDS[number];
export type VisitMode = typeof VISIT_MODES[number];
export interface VisitEvent { seq: number; kind: VisitEventKind; mode?: VisitMode }
export interface VisitFirst {
  /** Host of `document.referrer`, lower case; absent for a direct visit. */
  referrerHost?: string;
  /** Landing path. The client sends no query or fragment; the server drops them again. */
  path: string;
}
export interface VisitMessage { visit: string; first?: VisitFirst; events?: VisitEvent[] }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HOST = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const IPV4 = /^[0-9.]+$/;
const PATH = /^\/[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*$/;

/** A plain DNS-style host: no port, userinfo, path or IP address (a literal IP would identify a person's own device or network). */
export const isVisitHost = (v: unknown): v is string => typeof v === 'string' && HOST.test(v) && !IPV4.test(v);

/** Path without query and fragment, cut to `VISIT_MAX_PATH`. `null` when nothing safe remains. */
export function sanitizeVisitPath(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > VISIT_MAX_WIRE_PATH) return null;
  const path = v.split(/[?#]/)[0]!.slice(0, VISIT_MAX_PATH);
  return PATH.test(path) ? path : null;
}

const isEvent = (v: unknown): v is VisitEvent => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const e = v as Record<string, unknown>;
  if (!Object.keys(e).every(k => k === 'seq' || k === 'kind' || k === 'mode')) return false;
  if (typeof e.seq !== 'number' || !Number.isInteger(e.seq) || e.seq < 1 || e.seq > VISIT_MAX_SEQ) return false;
  if (typeof e.kind !== 'string' || !(VISIT_EVENT_KINDS as readonly string[]).includes(e.kind)) return false;
  const hasMode = Object.hasOwn(e, 'mode');
  if (hasMode && (typeof e.mode !== 'string' || !(VISIT_MODES as readonly string[]).includes(e.mode))) return false;
  return e.kind === 'match-start' ? hasMode : e.kind === 'match-end' ? true : !hasMode;
};

export function isVisitMessage(value: unknown): value is VisitMessage {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (!Object.keys(v).every(k => k === 'visit' || k === 'first' || k === 'events')) return false;
  if (typeof v.visit !== 'string' || !UUID.test(v.visit)) return false;
  if (Object.hasOwn(v, 'first')) {
    const f = v.first;
    if (typeof f !== 'object' || f === null || Array.isArray(f)) return false;
    const first = f as Record<string, unknown>;
    if (!Object.keys(first).every(k => k === 'referrerHost' || k === 'path')) return false;
    if (Object.hasOwn(first, 'referrerHost') && !isVisitHost(first.referrerHost)) return false;
    if (sanitizeVisitPath(first.path) === null) return false;
  }
  if (Object.hasOwn(v, 'events')) {
    if (!Array.isArray(v.events) || v.events.length > VISIT_MAX_EVENTS_PER_MESSAGE || !v.events.every(isEvent)) return false;
  }
  return true;
}
