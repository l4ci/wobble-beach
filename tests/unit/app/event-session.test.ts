import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { createEventSession } from '../../../src/app/online/event-session';
import { fakeSignaling } from '../net/fake-webrtc';

const event = weeklyEventAt(1767571200000), serverTime = event.startsAt + 1000;
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
it('probes on its own socket, anchors server time to monotonic time, and cleans up success', async () => {
  const sig = fakeSignaling(); let mono = 50;
  const service = createEventSession({ connect: () => sig, now: () => mono, wallNow: () => 9e12 });
  const request = service.current();
  expect(sig.sent).toEqual([{ t: 'event-info' }]);
  sig.emit({ t: 'event-info', playlist: event, serverTime });
  expect(await request).toEqual(event); expect(sig.closeCalled).toBe(true);
  mono += 500;
  expect(service.now()).toBe(serverTime + 500);
  expect(vi.getTimerCount()).toBe(0);
});
it.each(['timeout', 'close', 'error', 'cancel'] as const)('fails closed and disposes the capability probe on %s', async failure => {
  const sig = fakeSignaling();
  const service = createEventSession({ connect: () => sig, now: () => 0, wallNow: () => 0 });
  const request = service.current(); const result = request.catch(error => error);
  if (failure === 'timeout') await vi.advanceTimersByTimeAsync(5000);
  if (failure === 'close') sig.end();
  if (failure === 'error') sig.emit({ t: 'error', code: 'bad-request' });
  if (failure === 'cancel') service.cancel();
  expect(await result).toMatchObject({ reason: 'event-unavailable' });
  expect(sig.closeCalled).toBe(true); expect(vi.getTimerCount()).toBe(0);
});
it('rejects a different server renewal without replacing the selected event', async () => {
  const sig = fakeSignaling();
  const service = createEventSession({ connect: () => sig, now: () => 0, wallNow: () => serverTime });
  const next = weeklyEventAt(event.endsAt);
  const result = service.renewal(sig, event, true).catch(error => error);
  sig.emit({ t: 'playlist', playlist: next, serverTime: next.startsAt + 1 });
  expect(await result).toMatchObject({ reason: 'event-expired' });
  expect(sig.closeCalled).toBe(false); expect(vi.getTimerCount()).toBe(0);
});
