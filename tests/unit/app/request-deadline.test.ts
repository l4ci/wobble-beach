import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestDeadline } from '../../../src/app/request-deadline';

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('requestDeadline', () => {
  it('returns completed work and removes its timer without aborting later', async () => {
    let signal!: AbortSignal;
    const result = await requestDeadline(async current => { signal = current; return 'parsed response'; }, 20);
    expect(result).toBe('parsed response');
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(20);
    expect(signal.aborted).toBe(false);
  });

  it.each(['throw', 'reject'] as const)('preserves an operation %s and cleans up its timer', async kind => {
    const error = new Error('request failed');
    let signal!: AbortSignal;
    const pending = requestDeadline(current => {
      signal = current;
      if (kind === 'throw') throw error;
      return Promise.reject(error);
    }, 20);
    await expect(pending).rejects.toBe(error);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(20);
    expect(signal.aborted).toBe(false);
  });

  it.each(['headers', 'body'] as const)('bounds stalled %s even when the network ignores abort', async phase => {
    const headers = deferred<Response>(), body = deferred<unknown>();
    const response = new Response('{}');
    vi.spyOn(response, 'json').mockReturnValue(body.promise);
    const fetch = vi.fn<typeof globalThis.fetch>().mockReturnValue(headers.promise);
    const error = new Error('caller deadline');
    const rejected = vi.fn();
    const pending = requestDeadline(async signal => {
      const res = await fetch('/endpoint', { signal });
      return await res.json() as unknown;
    }, 20, error).catch(rejected);
    if (phase === 'body') headers.resolve(response);
    await vi.advanceTimersByTimeAsync(19);
    expect(rejected).not.toHaveBeenCalled();
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1); await pending;
    expect(rejected).toHaveBeenCalledExactlyOnceWith(error);
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    headers.resolve(response); body.resolve({ late: true });
    await vi.advanceTimersByTimeAsync(100);
    expect(rejected).toHaveBeenCalledOnce();
  });

  it('also rejects at the deadline when abort immediately rejects the network work', async () => {
    const error = new Error('timeout');
    const pending = requestDeadline(signal => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    }), 20, error);
    const result = pending.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(20);
    expect(await result).toBe(error);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('observes a rejection arriving after timeout without another settlement or unhandled rejection', async () => {
    const work = deferred<never>(), rejected = vi.fn();
    const pending = requestDeadline(() => work.promise, 20).catch(rejected);
    await vi.advanceTimersByTimeAsync(20); await pending;
    work.reject(new Error('late network failure'));
    await vi.advanceTimersByTimeAsync(100);
    expect(rejected).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'timeout' }));
    expect(vi.getTimerCount()).toBe(0);
  });
});
