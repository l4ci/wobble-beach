/** Apart from `net/webrtc.ts` (#2980): the certificate is made while the connection code still loads. */
let pageCert: Promise<RTCCertificate | null> | null = null;
/**
 * One certificate per page, generated once: the other side pins its fingerprint from the first link and accepts a
 * reconnect only from the same one. Null where the browser cannot generate one; a reconnect is then refused (fail closed).
 */
export function pageCertificate(): Promise<RTCCertificate | null> {
  pageCert ??= RTCPeerConnection.generateCertificate({ name: 'ECDSA', namedCurve: 'P-256' } as EcKeyGenParams).then(c => c, () => null);
  return pageCert;
}

/** The page goes on with the certificate of a page that was closed (#2964): the other side knows its fingerprint. */
export function adoptPageCertificate(c: RTCCertificate): void { pageCert = Promise.resolve(c); }
