import type { LinkPath } from '../config/net';

/** One entry a second at most; `at` is milliseconds since the start of the match, null: not measured then (a pause, no answer yet). */
export interface PerfSample { at: number; fps: number | null; rtt: number | null; jitter: number | null }
/** `lost`: no packet from the other side. `frozen`: the page itself stood still. `slow`: a low frame rate. */
export interface PerfEvent { kind: 'lost' | 'frozen' | 'slow'; at: number; ms: number }
/** What Performance overlay kept of the last online match (#2967): on this device only, without a name or an address. */
export interface PerfHistory {
  length: number;
  /** How long the match waited for the other player, in total. */
  waited: number;
  samples: PerfSample[];
  events: PerfEvent[];
  /** The connection type from the start, and each change of it. */
  paths: (LinkPath & { at: number })[];
}

type Row = readonly (string | number | null)[];
const KINDS = ['lost', 'frozen', 'slow'] as const, PATHS = ['lan', 'direct', 'net', 'relay', 'unknown'] as const, TRANSPORTS = ['udp', 'tcp', null] as const;

/** Rows of numbers and known words: a field nobody named here cannot reach the device's storage. */
export function encodePerfHistory(h: PerfHistory): string {
  return JSON.stringify({
    v: 1, length: h.length, waited: h.waited,
    samples: h.samples.map(s => [s.at, s.fps, s.rtt, s.jitter]),
    events: h.events.map(e => [e.kind, e.at, e.ms]),
    paths: h.paths.map(p => [p.at, p.kind, p.transport]),
  });
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const orNull = (v: unknown): v is number | null => v === null || isNumber(v);
function rows<T>(value: unknown, read: (row: Row) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const out = value.map(row => Array.isArray(row) ? read(row as Row) : null);
  return out.some(row => row === null) ? null : out as T[];
}

/** Null for anything this build did not write: the history is worth nothing without its form, so nothing is repaired. */
export function decodePerfHistory(text: string | null): PerfHistory | null {
  let raw: unknown;
  try { raw = JSON.parse(text ?? ''); } catch { return null; }
  const doc = raw as Partial<Record<'v' | keyof PerfHistory, unknown>> | null;
  if (doc?.v !== 1 || !isNumber(doc.length) || !isNumber(doc.waited)) return null;
  const samples = rows<PerfSample>(doc.samples, ([at, fps, rtt, jitter]) => isNumber(at) && orNull(fps) && orNull(rtt) && orNull(jitter) ? { at, fps, rtt, jitter } : null);
  const events = rows<PerfEvent>(doc.events, ([word, at, ms]) => { const kind = KINDS.find(k => k === word); return kind && isNumber(at) && isNumber(ms) ? { kind, at, ms } : null; });
  const paths = rows<PerfHistory['paths'][number]>(doc.paths, ([at, word, by]) => {
    const kind = PATHS.find(k => k === word), transport = TRANSPORTS.find(x => x === by);
    return kind && transport !== undefined && isNumber(at) ? { at, kind, transport } : null;
  });
  return samples && events && paths?.length ? { length: doc.length, waited: doc.waited, samples, events, paths } : null;
}
