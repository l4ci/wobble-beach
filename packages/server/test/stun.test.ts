import { parseServerMsg, type ServerMsg } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { loadStunUrls } from '../src/config';
import { testApp } from './test-app';

const secret = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const both = 'turn:relay.example:3478?transport=udp,turn:relay.example:3478?transport=tcp';
let app: FastifyInstance | undefined;
afterEach(async () => { await app?.close(); app = undefined; });

/** The first `n` messages a new signalling socket hears when it opens a room. */
async function heard(stunUrls: readonly string[] | undefined, n: number): Promise<(ServerMsg | null)[]> {
  app = await testApp({ newSecret: () => 'secret', stunUrls });
  await app.ready();
  const got: (ServerMsg | null)[] = [];
  const socket = await new Promise<{ terminate(): void }>((resolve, reject) => {
    app!.injectWS('/signal', {}, { onInit: ws => ws.on('message', raw => { got.push(parseServerMsg(String(raw))); if (got.length === n) resolve(ws); }) })
      .then(ws => ws.send(JSON.stringify({ t: 'create' })), reject);
  });
  socket.terminate();
  return got;
}

describe('the STUN server for direct connections (#2935)', () => {
  it('is the relay host, written once in the settings', () => {
    expect(loadStunUrls({ TURN_SECRET: secret, TURN_URLS: both })).toEqual(['stun:relay.example:3478']);
    expect(loadStunUrls({ TURN_SECRET: secret, TURN_URLS: 'turn:[2001:db8::1]:3478,turns:relay.example:5349?transport=tcp,turn:relay.example' })).toEqual(['stun:[2001:db8::1]:3478', 'stun:relay.example']);
  });

  it('is absent while the relay is off, unless STUN_URLS names one', () => {
    expect(loadStunUrls({})).toEqual([]);
    expect(loadStunUrls({ TURN_URLS: both, STUN_URLS: ' ' })).toEqual([]);
    expect(loadStunUrls({ STUN_URLS: 'stun:other.example:3478' })).toEqual(['stun:other.example:3478']);
    expect(loadStunUrls({ TURN_SECRET: secret, TURN_URLS: both, STUN_URLS: 'stun:a.example, stun:b.example' })).toEqual(['stun:a.example', 'stun:b.example']);
  });

  // A browser refuses the whole connection for one address it cannot read, so the server must not start with one.
  it.each(['turn:relay.example', 'relay.example', 'stun:a,', Array(5).fill('stun:a.example').join(','), 'stun:a.example?transport=udp', 'stun:a.example:65536', 'stun:a.example:0',
    'stun:a.example:port', 'stun:a.example;', 'stun:a.example;stun:b.example', 'stun:user@a.example', 'stun:a.example/path', 'stun:', 'stun:[::g]:3478', `stun:${'a'.repeat(129)}.example`,
    'stun:a.example,stun:b.example:70000'])('refuses STUN_URLS=%s at the start', value => {
    expect(() => loadStunUrls({ STUN_URLS: value })).toThrow(/^STUN_URLS must contain 1\.\.4 STUN URLs/);
  });

  it('is the first message of every socket, before a room and without a login', async () => {
    const [first, second] = await heard(['stun:relay.example:3478'], 2);
    expect(first).toEqual({ t: 'stun', urls: ['stun:relay.example:3478'] });
    expect(second?.t).toBe('room');
  });

  it.each([[undefined], [[]]])('stays unsaid when there is none (%s)', async urls => {
    expect((await heard(urls, 1)).map(m => m?.t)).toEqual(['room']);
  });
});
