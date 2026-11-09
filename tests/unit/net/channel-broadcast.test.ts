import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { broadcastChannel } from '../../../src/net/channel-broadcast';
import type { NetMsg } from '../../../src/net/protocol';

/** Raw structured-clone deliveries: `deliver` hands the adapter whatever a peer tab could post, valid or not. */
class FakeBroadcastChannel extends EventTarget {
  static last: FakeBroadcastChannel;
  constructor(readonly name: string) { super(); FakeBroadcastChannel.last = this; }
  postMessage(): void {}
  close(): void {}
  deliver(data: unknown): void { this.dispatchEvent(new MessageEvent('message', { data })); }
}

const frame = { left: false, right: true, axis: 0.5, jump: false, jumpPressed: false, dragX: null };

describe('broadcastChannel ingress', () => {
  beforeEach(() => { vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel); });
  afterEach(() => { vi.unstubAllGlobals(); });

  const malformed: [string, unknown][] = [
    ['null', null], ['primitive', 7], ['array', []], ['unknown tag', { t: 'nope' }], ['no tag', {}],
    ['input without frame', { t: 'input', tick: 1 }], ['input with null frame', { t: 'input', tick: 1, frame: null }],
    ['input with array frame', { t: 'input', tick: 1, frame: [] }],
    ['NaN axis', { t: 'input', tick: 1, frame: { ...frame, axis: NaN } }],
    ['Infinity axis', { t: 'input', tick: 1, frame: { ...frame, axis: Infinity } }],
    ['string flag', { t: 'input', tick: 1, frame: { ...frame, left: 'true' } }],
    ['missing dragX', { t: 'input', tick: 1, frame: { left: false, right: false, axis: 0, jump: false, jumpPressed: false } }],
    ['negative tick', { t: 'input', tick: -1, frame }], ['fractional tick', { t: 'input', tick: 1.5, frame }],
    ['string tick', { t: 'input', tick: '1', frame }], ['Infinity tick', { t: 'input', tick: Infinity, frame }],
    ['checksum without sum', { t: 'checksum', tick: 1, inputs: 1 }],
    ['checksum overflow', { t: 'checksum', tick: 1, sum: 0x1_0000_0000, inputs: 1 }],
    ['checksum NaN', { t: 'checksum', tick: 1, sum: 1, inputs: NaN }],
  ];

  it.each(malformed)('drops %s and still delivers the next valid frame', (_label, bad) => {
    const ch = broadcastChannel('t');
    const got: NetMsg[] = [];
    ch.onMessage(m => got.push(m));
    const fake = FakeBroadcastChannel.last;
    expect(() => fake.deliver(bad)).not.toThrow();
    expect(got).toEqual([]);
    fake.deliver({ t: 'input', tick: 1, frame });
    expect(got).toEqual([{ t: 'input', tick: 1, frame }]);
  });

  it('delivers valid checksums at the uint32 boundaries and tick 0 to every subscriber, until unsubscribed', () => {
    const ch = broadcastChannel('t');
    const a: NetMsg[] = [], b: NetMsg[] = [];
    const offA = ch.onMessage(m => a.push(m));
    ch.onMessage(m => b.push(m));
    const msg = { t: 'checksum', tick: 0, sum: 0xffffffff, inputs: 0 } as const;
    FakeBroadcastChannel.last.deliver(msg);
    offA();
    FakeBroadcastChannel.last.deliver(msg);
    expect(a).toEqual([msg]);
    expect(b).toEqual([msg, msg]);
  });
});
