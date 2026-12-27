import { parseServerMsg, type ServerMsg } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { loadClockAlign } from '../src/config';
import { testApp } from './test-app';

let app: FastifyInstance | undefined;
afterEach(async () => { await app?.close(); app = undefined; });

/** The first `n` messages a new signalling socket hears when it opens a room. */
async function heard(clockAlign: boolean | undefined, n: number): Promise<(ServerMsg | null)[]> {
  app = await testApp({ newSecret: () => 'secret', clockAlign });
  await app.ready();
  const got: (ServerMsg | null)[] = [];
  let ws: WebSocket;
  await new Promise<void>((resolve, reject) => {
    const take = (socket: WebSocket) => { ws = socket; socket.on('message', raw => { got.push(parseServerMsg(String(raw))); if (got.length === n) resolve(); }); };
    app!.injectWS('/signal', {}, { onInit: take }).then(socket => socket.send(JSON.stringify({ t: 'create' })), reject);
  });
  ws!.terminate();
  return got;
}

describe('the switch of the clock alignment (#2925)', () => {
  it('says nothing while it is on: clients keep both sides in step by default', async () => {
    expect((await heard(undefined, 1)).map(m => m?.t)).toEqual(['room']);
  });
  it('tells every socket before its room when it is off', async () => {
    const [first, second] = await heard(false, 2);
    expect(first).toEqual({ t: 'align', on: false });
    expect(second?.t).toBe('room');
  });
  it.each([[undefined, true], ['', true], ['on', true], ['0', false], ['OFF', false], ['false', false]])('CLOCK_ALIGN=%s is %s', (value, on) => {
    expect(loadClockAlign({ CLOCK_ALIGN: value })).toBe(on);
  });
  it('refuses a word it does not know', () => { expect(() => loadClockAlign({ CLOCK_ALIGN: 'of' })).toThrow('CLOCK_ALIGN must be on or off'); });
});
