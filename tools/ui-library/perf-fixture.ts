import type { PerfEvent, PerfHistory } from '../../src/storage/perf-history';
import type { PerfView } from '../../src/ui/screens/perf-overlay';
import type { Lang } from '../../src/i18n';

/** Controlled values of the performance overlay cases and their browser spec (#2967). */
declare global {
  interface Window {
    __perfView?: (view: PerfView | null, offline?: boolean) => void;
    __perfLanguage?: (lang: Lang) => Promise<void>;
    /** The button for the tilt permission, as a match with tilt shows it. */
    __perfTilt?: (show: boolean) => void;
    __perfScore?: () => { left: number; right: number; top: number; bottom: number };
  }
}

/** A match of three minutes, second by second; `events` shape its curves. No random values: a picture stays the same. */
export function perfHistory(events: readonly PerfEvent[] = [], relayFrom?: number): PerfHistory {
  const within = (at: number, kind: PerfEvent['kind']) => events.some(e => e.kind === kind && at >= e.at && at <= e.at + e.ms);
  const samples = Array.from({ length: 184 }, (_, i) => {
    const at = (i + 1) * 1000, lost = within(at, 'lost'), after = events.some(e => e.kind === 'lost' && at > e.at + e.ms && at <= e.at + e.ms + 3000);
    return {
      at, fps: within(at, 'frozen') ? null : within(at, 'slow') ? 24 + i % 4 : 60 - (i % 7 === 0 ? 2 : 0),
      rtt: lost ? null : after ? 260 : 46 + (i * 7) % 13, jitter: lost ? null : after ? 70 : 3 + i % 3,
    };
  });
  const paths: PerfHistory['paths'] = [{ at: 0, kind: 'net', transport: 'udp' }];
  if (relayFrom !== undefined) paths.push({ at: relayFrom, kind: 'relay', transport: 'tcp' });
  return { length: 184_000, waited: events.some(e => e.kind === 'lost') ? 12_600 : 400, samples, events: [...events], paths };
}
export const PERF_HISTORIES = {
  good: perfHistory(),
  dropout: perfHistory([{ kind: 'lost', at: 125_000, ms: 12_000 }], 137_000),
  slow: perfHistory([{ kind: 'slow', at: 62_000, ms: 8000 }]),
  frozen: perfHistory([{ kind: 'frozen', at: 40_000, ms: 6000 }]),
};
