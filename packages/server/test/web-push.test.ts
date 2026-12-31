import { PUSH_ENDPOINT_MAX } from '@wobble/shared';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPushKeys } from '../src/config';
import { allowedEndpoint, normalizeEndpoint, createVapidKeys, createWebPush, encryptPush, validPushKeys, validVapidKeys, vapidHeader } from '../src/web-push';

const unb64 = (s: string) => Buffer.from(s, 'base64url');

/** What the browser does with a message (RFC 8291), with its own private key. */
function decrypt(body: Buffer, privateKey: Buffer, auth: Buffer): string {
  const ua = createECDH('prime256v1'); ua.setPrivateKey(privateKey);
  const salt = body.subarray(0, 16), sender = body.subarray(21, 21 + body[20]!), sealed = body.subarray(21 + body[20]!);
  const ikm = Buffer.from(hkdfSync('sha256', ua.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), sender]), 32));
  const derive = (label: string, n: number) => Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from(`Content-Encoding: ${label}\0`), n));
  const d = createDecipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
  d.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
  expect(plain.at(-1)).toBe(2);
  return plain.subarray(0, -1).toString();
}
function browser() {
  const ua = createECDH('prime256v1'); ua.generateKeys();
  const auth = randomBytes(16);
  return { privateKey: ua.getPrivateKey(), auth, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
}
const closers: (() => void)[] = [];
afterEach(() => { for (const close of closers.splice(0)) close(); vi.restoreAllMocks(); });

describe('3210 web push', () => {
  it('encrypts the example of RFC 8291 byte for byte', () => {
    const sender = createECDH('prime256v1');
    sender.setPrivateKey(unb64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'));
    const body = encryptPush(Buffer.from('When I grow up, I want to be a watermelon'),
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', unb64('DGv6ra1nlYgDCS1FRnbzlw'), sender);
    expect(body.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });

  it('accepts only https on the default port at a known push service', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://android.googleapis.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=x', 'https://fcm.googleapis.com:443/x']) expect(allowedEndpoint(ok), ok).toBe(true);
    for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evilfcm.googleapis.com/x', 'https://push.apple.com/x', 'https://evil-push.apple.com/x',
      'https://a:b@fcm.googleapis.com/x', 'https://fcm.googleapis.com@evil.example/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://fcm.googleapis.com./x', 'not a url', '']) expect(allowedEndpoint(bad), bad).toBe(false);
  });

  it('stores the address normalised and without fragment, and refuses control characters and spaces', () => {
    expect(normalizeEndpoint('https://FCM.googleapis.com:443/a/../b?x=1#frag')).toBe('https://fcm.googleapis.com/b?x=1');
    for (const bad of ['https://fcm.googleapis.com/a\nb', 'https://fcm.googleapis.com/a\tb', 'https://fcm.googleapis.com/a b', 'https://fcm.googleapis.com/a\u0000', 'https://fcm.googleapis.com/a\u007f', ' https://fcm.googleapis.com/a', 'https://evil.example/x']) expect(normalizeEndpoint(bad), JSON.stringify(bad)).toBeNull();
  });

  it('measures the length of the address after normalising it', () => {
    const start = 'https://fcm.googleapis.com/';
    const long = start + '\u00e4'.repeat(PUSH_ENDPOINT_MAX - start.length);
    expect(long.length).toBeLessThanOrEqual(PUSH_ENDPOINT_MAX);
    expect(normalizeEndpoint(long)).toBeNull();
    expect(normalizeEndpoint(start + 'a'.repeat(PUSH_ENDPOINT_MAX - start.length))).not.toBeNull();
  });

  it('accepts the keys a browser makes and no others', () => {
    const { keys } = browser();
    expect(validPushKeys(keys.p256dh, keys.auth)).toBe(true);
    expect(validPushKeys(keys.p256dh, 'short')).toBe(false);
    expect(validPushKeys(Buffer.alloc(65, 4).toString('base64url'), keys.auth)).toBe(false);
    expect(validPushKeys('abc', keys.auth)).toBe(false);
  });

  it('signs a VAPID token for the origin of the address', () => {
    const keys = createVapidKeys(), header = vapidHeader('https://fcm.googleapis.com/fcm/send/x', keys, 'https://wobble-beach.gg', 5_000);
    const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    const [head, claims, signature] = token!.split('.') as [string, string, string];
    expect(k).toBe(keys.publicKey);
    expect(JSON.parse(unb64(claims).toString())).toEqual({ aud: 'https://fcm.googleapis.com', exp: 5 + 12 * 3600, sub: 'https://wobble-beach.gg' });
    const point = unb64(keys.publicKey);
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, unb64(signature))).toBe(true);
  });

  /** A push service on this machine; `fetch` sends the calls for the real address to it. */
  async function service(status: number, headers: Record<string, string> = {}) {
    const got: { path: string; headers: IncomingHttpHeaders; body: Buffer }[] = [];
    const server = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (c: Buffer) => parts.push(c));
      req.on('end', () => { got.push({ path: req.url!, headers: req.headers, body: Buffer.concat(parts) }); res.writeHead(status, headers).end('x'.repeat(100_000)); });
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    closers.push(() => { server.closeAllConnections(); server.close(); });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const send = createWebPush({ vapid: createVapidKeys(), subject: 'https://wobble-beach.gg', now: () => 0, fetch: (url, init) => fetch(base + new URL(url as string).pathname, init) });
    return { got, send };
  }

  it('sends a payload that the browser can decrypt', async () => {
    const { got, send } = await service(201), ua = browser();
    expect(await send({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', ...ua.keys }, '{"title":"Hallo"}', { ttl: 180, urgent: true })).toBe('ok');
    expect(got[0]!.path).toBe('/fcm/send/abc');
    expect(got[0]!.headers).toMatchObject({ 'content-encoding': 'aes128gcm', ttl: '180', urgency: 'high' });
    expect(got[0]!.headers.authorization).toMatch(/^vapid t=.+, k=.+/);
    expect(decrypt(got[0]!.body, ua.privateKey, ua.auth)).toBe('{"title":"Hallo"}');
  });

  it.each([[404, 'gone'], [410, 'gone'], [429, 'failed'], [500, 'failed']] as const)('reads an answer %i as %s', async (status, result) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { send } = await service(status);
    expect(await send({ endpoint: 'https://fcm.googleapis.com/x', ...browser().keys }, 'p', { ttl: 1, urgent: false })).toBe(result);
  });

  it('follows no redirect, calls no unknown host and logs neither address nor key', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { got, send } = await service(307, { Location: '/elsewhere' }), keys = browser().keys;
    expect(await send({ endpoint: 'https://fcm.googleapis.com/secret-address', ...keys }, 'p', { ttl: 1, urgent: false })).toBe('failed');
    expect(got.map(r => r.path)).toEqual(['/secret-address']);
    expect(await send({ endpoint: 'https://evil.example/x', ...keys }, 'p', { ttl: 1, urgent: false })).toBe('gone');
    expect(got).toHaveLength(1);
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain('secret-address');
    expect(logged).not.toContain(keys.p256dh);
  });

  it('reads the key pair from the environment, or nothing', () => {
    const keys = createVapidKeys();
    expect(validVapidKeys(keys)).toBe(true);
    expect(loadPushKeys({ PUSH_VAPID_PUBLIC_KEY: '', PUSH_VAPID_PRIVATE_KEY: '' })).toBeUndefined();
    expect(loadPushKeys({ PUSH_VAPID_PUBLIC_KEY: keys.publicKey, PUSH_VAPID_PRIVATE_KEY: keys.privateKey })).toEqual(keys);
    expect(() => loadPushKeys({ PUSH_VAPID_PUBLIC_KEY: keys.publicKey })).toThrow(/one key pair/);
    expect(() => loadPushKeys({ PUSH_VAPID_PUBLIC_KEY: keys.publicKey, PUSH_VAPID_PRIVATE_KEY: createVapidKeys().privateKey })).toThrow(/one key pair/);
  });
});
