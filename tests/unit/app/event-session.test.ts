import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { createEventSession, type EventAttempt } from '../../../src/app/online/event-session';
import { createAttempts } from '../../../src/app/online/attempt';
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

it('keeps event choice and expiry ownership out of the online coordinator (#2000)', () => {
  const service = readFileSync(new URL('../../../src/app/online-service.ts', import.meta.url), 'utf8');
  expect(service).not.toMatch(/let (selectedEvent|roomEvent|eventExpiryTimer):|playlistChecked: boolean/);
});

it('learns room events without a prior selection and rejects missing or mismatched selected metadata', () => {
  const events = createEventSession({ connect: fakeSignaling, now: () => 0, wallNow: () => 0 });
  const room = events.fresh();
  room.learn(event, serverTime);
  expect(room.room).toEqual(event);
  expect(room.selected).toBeNull();
  expect(events.now()).toBe(serverTime);
  expect(() => room.verify()).not.toThrow();

  const selected = events.fresh();
  selected.admit(event);
  expect(() => selected.verify()).toThrow('event-unavailable');
  // A socket broadcast alone is not the transport's admission confirmation.
  expect(selected.observe(event, serverTime)).toBe(true);
  expect(() => selected.verify()).toThrow('event-unavailable');
  expect(() => selected.learn(null)).toThrow('event-unavailable');
  expect(() => selected.learn(weeklyEventAt(event.endsAt))).toThrow('event-unavailable');
  selected.learn(event, serverTime);
  expect(() => selected.verify()).not.toThrow();
  expect(selected.room).toEqual(event);
});

it('expires only the fresh retry, retaining selection but requiring fresh room admission', async () => {
  let mono = 0;
  const events = createEventSession({ connect: fakeSignaling, now: () => mono, wallNow: () => 0 });
  events.adopt(event.endsAt - 1000);
  const attempts = createAttempts<EventAttempt>({ fresh: events.fresh, release: scope => scope.release() });
  const oldExpiry = vi.fn(), retryExpiry = vi.fn();
  attempts.current().run(scope => {
    scope.admit(event); scope.learn(event);
    scope.arm(event, 'searching', oldExpiry);
  });
  mono = 400; await vi.advanceTimersByTimeAsync(400);
  const selected = attempts.current().run(scope => scope.selected)!;
  const retry = attempts.supersede();
  expect(vi.getTimerCount()).toBe(0);
  retry.run(scope => {
    scope.admit(selected);
    expect(scope.selected).toEqual(event);
    expect(scope.room).toBeNull();
    expect(() => scope.verify()).toThrow('event-unavailable');
    scope.arm(selected, 'searching', retryExpiry);
  });
  mono = 999; await vi.advanceTimersByTimeAsync(599);
  expect(retryExpiry).not.toHaveBeenCalled();
  mono = 1000; await vi.advanceTimersByTimeAsync(1);
  expect(retryExpiry).toHaveBeenCalledOnce();
  expect(oldExpiry).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('expires a rematch consent once and releases its replacement before the next attempt', async () => {
  let mono = 0;
  const events = createEventSession({ connect: fakeSignaling, now: () => mono, wallNow: () => 0 });
  events.adopt(event.endsAt - 1000);
  const attempts = createAttempts<EventAttempt>({ fresh: events.fresh, release: scope => scope.release() });
  const consentExpired = vi.fn(), replacedConsent = vi.fn(), nextExpired = vi.fn();
  attempts.current().run(scope => scope.arm(event, 'rematch', consentExpired));
  mono = 1000; await vi.advanceTimersByTimeAsync(1000);
  expect(consentExpired).toHaveBeenCalledOnce();
  const next = weeklyEventAt(event.endsAt);
  attempts.current().run(scope => scope.arm(next, 'rematch', replacedConsent));
  const replacement = attempts.supersede();
  expect(vi.getTimerCount()).toBe(0);
  replacement.run(scope => scope.arm(next, 'searching', nextExpired));
  mono += next.endsAt - event.endsAt;
  await vi.advanceTimersByTimeAsync(next.endsAt - event.endsAt);
  expect(replacedConsent).not.toHaveBeenCalled();
  expect(nextExpired).toHaveBeenCalledOnce();
  expect(consentExpired).toHaveBeenCalledOnce();
  replacement.release();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['begin', 'release'] as const)('clears expiry resources on %s without discarding learned room rules', async boundary => {
  const events = createEventSession({ connect: fakeSignaling, now: () => 0, wallNow: () => event.endsAt - 1000 });
  const attempts = createAttempts<EventAttempt>({ fresh: events.fresh, release: scope => scope.release() });
  const expired = vi.fn();
  attempts.current().run(scope => {
    scope.learn(event);
    scope.arm(event, 'searching', expired);
    scope.arm(event, 'rematch', expired);
  });
  expect(vi.getTimerCount()).toBe(1);
  if (boundary === 'begin') attempts.current().run(scope => scope.clear());
  else attempts.current().release();
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(1000);
  expect(expired).not.toHaveBeenCalled();
  expect(attempts.current().run(scope => scope.room)).toEqual(event);
});
