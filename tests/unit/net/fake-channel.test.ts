import { expect, it } from 'vitest';
import { fakeLink, handChannel } from './fake-channel';

it('unsubscribing a fake link listener twice leaves other listeners connected', () => {
  const link = fakeLink({ seed: 1, minLatency: 1, maxLatency: 1, jitter: 0 });
  const seen: number[] = [];
  const off = link.ends[1].onMessage(() => {});
  link.ends[1].onMessage(msg => { if (msg.t === 'ping') seen.push(msg.n); });
  off(); off();
  link.ends[0].send({ t: 'ping', n: 7 }); link.advance();
  expect(seen).toEqual([7]);
});

it('unsubscribing a hand channel listener twice leaves other listeners connected', () => {
  const channel = handChannel(), seen: number[] = [];
  const off = channel.onMessage(() => {});
  channel.onMessage(msg => { if (msg.t === 'ping') seen.push(msg.n); });
  off(); off(); channel.deliver({ t: 'ping', n: 7 });
  expect(seen).toEqual([7]);
});
