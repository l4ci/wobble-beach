import { afterEach, describe, expect, it, vi } from 'vitest';
import { readWatchList } from '../../../src/net/watch';
import { connectWatch } from '../../../src/net/watch-socket';

afterEach(() => { vi.unstubAllGlobals(); });

/** What an older server gets must stay what it knows: it closes a socket over a field it does not. */
describe('who asks to watch (#2895)', () => {
  it.each([[null, { t: 'open', id: 'm1' }], ['w1', { t: 'open', id: 'm1', pass: 'w1' }]] as const)('is named on the socket only with a pass (%s)', (pass, sent) => {
    const out: unknown[] = [];
    vi.stubGlobal('WebSocket', class extends EventTarget { constructor() { super(); sockets.push(this); } send(m: string) { out.push(JSON.parse(m)); } close() {} });
    const sockets: EventTarget[] = [];
    connectWatch('ws://x/watch', 'm1', pass); sockets[0]!.dispatchEvent(new Event('open'));
    expect(out).toEqual([sent]);
  });
  it.each([[null, undefined], ['w1', { authorization: 'Watch w1' }]] as const)('is named for the list only with a pass, and no cache keeps the answer (%s)', async (pass, headers) => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetched);
    await readWatchList('http://x/watch/matches?sim=1', pass);
    expect(fetched.mock.calls[0]![1]).toMatchObject({ cache: 'no-store', credentials: 'omit' });
    expect(fetched.mock.calls[0]![1].headers).toEqual(headers);
  });
});
