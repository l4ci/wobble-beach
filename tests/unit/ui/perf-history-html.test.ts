import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { perfHistoryHtml } from '../../../src/ui/screens/perf-overlay';
import { loadLang, loadLateTexts, setLang } from '../../../src/i18n';
import type { PerfHistory } from '../../../src/storage/perf-history';

const history = (over: Partial<PerfHistory> = {}): PerfHistory => ({
  length: 180_000, waited: 1240, events: [], paths: [{ at: 0, kind: 'net', transport: 'udp' }],
  samples: [{ at: 1000, fps: 60, rtt: 40, jitter: 2 }, { at: 2000, fps: 61, rtt: null, jitter: null }, { at: 3000, fps: 59, rtt: 60, jitter: 4 }], ...over,
});
beforeAll(async () => { await loadLang('en'); setLang('en'); await loadLateTexts(); });
afterEach(() => { setLang('en'); });

describe('the last online match in words (#2967)', () => {
  it('names each thing that went wrong, with its length and its time in the match', () => {
    const html = perfHistoryHtml(history({ events: [{ kind: 'lost', at: 125_000, ms: 12_000 }, { kind: 'slow', at: 9000, ms: 8000 }, { kind: 'frozen', at: 61_000, ms: 900 }] }));
    expect(html).toContain('Connection lost for 12 seconds at 2:05');
    expect(html).toContain('Low frame rate for 8 seconds at 0:09');
    expect(html).toContain('Game stood still for 1 second at 1:01');
  });
  it('says so when nothing went wrong, with the averages, the wait and the connection type', () => {
    const html = perfHistoryHtml(history());
    expect(html).toContain('No connection loss and no low frame rate.');
    expect(html).toContain('Direct, internet · UDP');
    expect(html).toContain('Average delay 50 ms, variation 3 ms');
    expect(html).toContain('1.2 s in total');
  });
  it('names a later connection type with its time, and an unknown one', () => {
    expect(perfHistoryHtml(history({ paths: [{ at: 0, kind: 'lan', transport: null }, { at: 137_000, kind: 'relay', transport: 'tcp' }] }))).toContain('From 2:17: Through a relay · TCP');
    expect(perfHistoryHtml(history({ paths: [{ at: 0, kind: 'unknown', transport: null }] }))).toContain('Path unknown');
  });
  it('keeps the scale at 60 for a screen that counts 61, and breaks the line where no value is', () => {
    const html = perfHistoryHtml(history()), lines = [...html.matchAll(/<path d="([^"]*)"/g)].map(m => m[1]!);
    expect(html).toContain('<span class="pc-top">60</span>');
    expect(lines[0]!.match(/M/g)).toHaveLength(1);
    expect(lines[1]!.match(/M/g)).toHaveLength(2);
  });
  it('draws a match that ended before the first reading', () => {
    expect(perfHistoryHtml(history({ length: 0, samples: [] }))).not.toMatch(/NaN|Infinity/);
  });
});
