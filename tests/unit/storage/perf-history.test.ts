import { expect, it } from 'vitest';
import { decodePerfHistory, encodePerfHistory, type PerfHistory } from '../../../src/storage/perf-history';

const HISTORY: PerfHistory = {
  length: 60_000, waited: 1200,
  samples: [{ at: 1000, fps: 60, rtt: 41, jitter: 3 }, { at: 2000, fps: null, rtt: null, jitter: null }],
  events: [{ kind: 'lost', at: 12_000, ms: 4000 }],
  paths: [{ at: 0, kind: 'net', transport: 'udp' }],
};

it('reads back what it wrote', () => {
  expect(decodePerfHistory(encodePerfHistory(HISTORY))).toEqual(HISTORY);
});

it('writes only numbers and known words, whatever the objects carry', () => {
  const tainted = structuredClone(HISTORY) as PerfHistory & { name?: string };
  tainted.name = 'Lena'; (tainted.paths[0] as { address?: string }).address = '192.0.2.7';
  const text = encodePerfHistory(tainted);
  expect(text).not.toContain('Lena'); expect(text).not.toContain('192.0.2');
});

it.each([null, '', '{', '[]', '{"v":2}', '{"v":1,"length":"x"}', encodePerfHistory(HISTORY).replace('lost', 'gone')])('refuses %s', text => {
  expect(decodePerfHistory(text)).toBeNull();
});
