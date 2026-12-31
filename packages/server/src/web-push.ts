import { PUSH_ENDPOINT_MAX } from '@wobble/shared';
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign, type ECDH } from 'node:crypto';

/** Web Push on `node:crypto`: VAPID (RFC 8292) and the aes128gcm encryption of RFC 8291. */

export interface VapidKeys { publicKey: string; privateKey: string }
/** Where a message goes: the address and the two keys of a `PushSubscription`, base64url. */
export interface PushTarget { endpoint: string; p256dh: string; auth: string }
export interface PushSendOptions { /** Seconds the push service keeps an undelivered message. */ ttl: number; urgent: boolean }
/** `gone`: the address does not work any more and is to be deleted. */
export type PushResult = 'ok' | 'gone' | 'failed';
export type SendPush = (target: PushTarget, payload: string, options: PushSendOptions) => Promise<PushResult>;

export const PUSH_TIMEOUT_MS = 5_000;
/** The push services of the browsers: Chrome and others (FCM), Firefox, Safari, Edge on Windows. */
const HOSTS = ['fcm.googleapis.com', 'android.googleapis.com'];
const SUFFIXES = ['.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'];

/** The server calls an address a client gave it: https on the default port, a known push service, no user name or password. */
export function allowedEndpoint(endpoint: string): boolean {
  let url: URL;
  try { url = new URL(endpoint); } catch { return false; }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') return false;
  return HOSTS.includes(url.hostname) || SUFFIXES.some(s => url.hostname.endsWith(s));
}

/** The address as it is stored and called: normalised, without a fragment. Null when it is not accepted. */
export function normalizeEndpoint(endpoint: string): string | null {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0020\u007f-\u009f]/.test(endpoint) || !allowedEndpoint(endpoint)) return null;
  const url = new URL(endpoint);
  url.hash = '';
  // Encoding can lengthen the address past what is stored.
  return url.href.length > PUSH_ENDPOINT_MAX ? null : url.href;
}

const b64 = (b: Buffer): string => b.toString('base64url');
const unb64 = (s: string): Buffer => Buffer.from(s, 'base64url');

/** An uncompressed P-256 point and a 16-byte secret, as a browser makes them. */
export function validPushKeys(p256dh: string, auth: string): boolean {
  const point = unb64(p256dh);
  if (point.length !== 65 || point[0] !== 4 || unb64(auth).length !== 16) return false;
  const probe = createECDH('prime256v1');
  probe.generateKeys();
  try { probe.computeSecret(point); return true; } catch { return false; }
}

const ephemeral = (): ECDH => { const e = createECDH('prime256v1'); e.generateKeys(); return e; };

/** The body of one message (RFC 8188 with one record, keys by RFC 8291). `salt` and `keys` are fixed only by the test vector. */
export function encryptPush(plaintext: Buffer, p256dh: string, auth: string, salt: Buffer = randomBytes(16), keys: ECDH = ephemeral()): Buffer {
  const receiver = unb64(p256dh), sender = keys.getPublicKey();
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), receiver, sender]);
  const ikm = Buffer.from(hkdfSync('sha256', keys.computeSecret(receiver), unb64(auth), info, 32));
  const derive = (label: string, length: number): Buffer => Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from(`Content-Encoding: ${label}\0`), length));
  const cipher = createCipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
  const body = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header);
  header.writeUInt32BE(4096, 16);
  header[20] = sender.length;
  return Buffer.concat([header, sender, body]);
}

/** Whether the two halves are one P-256 pair. */
export function validVapidKeys({ publicKey, privateKey }: VapidKeys): boolean {
  try {
    const e = createECDH('prime256v1');
    e.setPrivateKey(unb64(privateKey));
    return b64(e.getPublicKey()) === publicKey;
  } catch { return false; }
}

export function createVapidKeys(): VapidKeys {
  const e = createECDH('prime256v1');
  e.generateKeys();
  // A private key with leading zero bytes is shorter; the signature needs all 32.
  const d = Buffer.alloc(32), raw = e.getPrivateKey();
  raw.copy(d, 32 - raw.length);
  return { publicKey: b64(e.getPublicKey()), privateKey: b64(d) };
}

/** The `Authorization` header for `endpoint` (RFC 8292), valid for 12 hours. */
export function vapidHeader(endpoint: string, keys: VapidKeys, subject: string, now: number): string {
  const point = unb64(keys.publicKey);
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: b64(point.subarray(1, 33)), y: b64(point.subarray(33, 65)) } });
  const part = (v: object): string => b64(Buffer.from(JSON.stringify(v)));
  const data = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  return `vapid t=${data}.${b64(sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' }))}, k=${keys.publicKey}`;
}

export function createWebPush({ vapid, subject, now, fetch: call = fetch }: { vapid: VapidKeys; subject: string; now(): number; fetch?: typeof fetch }): SendPush {
  return async (target, payload, { ttl, urgent }) => {
    // Checked again here: a stored address is not trusted because it was accepted once.
    if (!allowedEndpoint(target.endpoint)) return 'gone';
    try {
      const res = await call(target.endpoint, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
        headers: { Authorization: vapidHeader(target.endpoint, vapid, subject, now()), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: urgent ? 'high' : 'normal' },
        body: new Uint8Array(encryptPush(Buffer.from(payload), target.p256dh, target.auth)),
      });
      // Nothing of the answer is read but its status.
      await res.body?.cancel();
      if (res.status === 404 || res.status === 410) return 'gone';
      if (res.ok) return 'ok';
      console.warn(JSON.stringify({ event: 'push-refused', status: res.status }));
    } catch (e) {
      console.warn(JSON.stringify({ event: 'push-failed', error: e instanceof Error ? e.name : typeof e }));
    }
    return 'failed';
  };
}
