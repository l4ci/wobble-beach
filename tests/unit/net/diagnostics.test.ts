import { expect, it } from 'vitest';
import { createDiagnostics } from '../../../src/net/diagnostics';
import { handChannel } from './fake-channel';
it('bounds runtime probes and RTT history, ignores unsolicited replies and stops on dispose', () => {
  let now = 0; const channel = handChannel(), d = createDiagnostics(channel, () => now);
  for (let n = 0; n < 100; n++) { now = n * 1000; d.pulse(); d.pulse(); }
  expect(d.snapshot().pendingPings).toBeLessThanOrEqual(8);
  d.receive({ t: 'netPong', n: -1 }); expect(d.snapshot().rttSamples).toEqual([]);
  for (let n = 0; n < 50; n++) {
    now += 1000; d.pulse(); const msg = channel.sent.at(-1)!;
    if (msg.t === 'netPing') { now += 20 + n % 2; d.receive({ t: 'netPong', n: msg.n }); }
  }
  const snapshot = d.snapshot(); expect(snapshot.rttSamples).toHaveLength(32); expect(snapshot.jitterMs).toBe(1);
  snapshot.rttSamples.length = 0; expect(d.snapshot().rttSamples).toHaveLength(32);
  d.dispose(); const count = channel.sent.length; now += 2000; d.pulse(); d.receive({ t: 'netPing', n: 99 });
  expect(channel.sent).toHaveLength(count); expect(d.snapshot().pendingPings).toBe(0);
});
it('does not accept a stale pong from a preceding match with the same sequence number', () => {
  const channel = handChannel(), d = createDiagnostics(channel, () => 100, 260);
  d.pulse();
  d.receive({ t: 'netPong', n: 1, match: 259 }); expect(d.snapshot().rttMs).toBeNull();
  d.receive({ t: 'netPong', n: 1, match: 260 }); expect(d.snapshot().rttMs).toBe(0);
});
