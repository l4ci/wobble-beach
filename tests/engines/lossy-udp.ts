import { createSocket, type Socket } from 'node:dgram';
import type { Page } from '@playwright/test';

/**
 * Real packet loss for a WebRTC link between two browser pages (#909). CDP `Network.emulateNetworkConditions` `packetLoss` has no
 * effect on a DataChannel (measured: 2000 of 2000 messages arrive at 50 %), and there is no loss switch in WebKit, so the loss
 * happens in a userspace UDP forwarder: the page rewrites each remote UDP host candidate to a forwarder port, the forwarder
 * relays the datagrams to the real address and drops a fraction of them in either direction. Every ICE pair, whichever the browser
 * picks, then crosses one forwarder per direction.
 *
 * `loss` and `delayMs` are read per datagram, so a run connects at 0 and switches them on afterwards: DTLS and ICE setup stay out of the figures.
 */
export interface LossyForwarder {
  /** Chance that a datagram is lost; a pair gives it for what `pages[0]` and what `pages[1]` sends. */
  loss: number | readonly [number, number];
  /** One-way delay in ms added to every datagram; a pair gives the delay of what `pages[0]` and what `pages[1]` sends. A constant delay keeps the order. */
  delayMs: number | readonly [number, number];
  stats: { relayed: number; dropped: number };
  /** The paths made so far carry nothing from now on, as after a change of the network; connections made later work. */
  cut(): void;
  close(): void;
}

/** Runs inside the page, before any script: remote candidates go through `window.__wbProxyFor(ip, port)`, which resolves to the forwarder port. */
export const REWRITE_CANDIDATES = `(() => {
  const CAND = /^(a=)?candidate:(\\S+) (\\d+) udp (\\d+) (\\d+\\.\\d+\\.\\d+\\.\\d+) (\\d+) typ host(.*)$/;
  const rewrite = async (line) => {
    const m = CAND.exec(line);
    if (!m) return null;   // tcp, IPv6, mDNS, srflx and relay candidates: dropped, so no path bypasses the forwarder
    const port = await window.__wbProxyFor(m[5], Number(m[6]));
    return (m[1] ?? '') + 'candidate:' + m[2] + ' ' + m[3] + ' udp ' + m[4] + ' 127.0.0.1 ' + port + ' typ host' + m[7];
  };
  const proto = RTCPeerConnection.prototype;
  const addIceCandidate = proto.addIceCandidate;
  proto.addIceCandidate = async function (init) {
    if (!init || !init.candidate) return addIceCandidate.call(this, init);
    const line = await rewrite(init.candidate);
    return line ? addIceCandidate.call(this, { ...init, candidate: line }) : undefined;
  };
  const setRemoteDescription = proto.setRemoteDescription;
  proto.setRemoteDescription = async function (desc) {
    if (!desc || !desc.sdp) return setRemoteDescription.call(this, desc);
    const lines = desc.sdp.split(/\\r?\\n/);
    const out = [];
    for (const l of lines) {
      if (!/^a=candidate:/.test(l)) { out.push(l); continue; }
      const r = await rewrite(l);
      if (r) out.push(r);
    }
    return setRemoteDescription.call(this, { type: desc.type, sdp: out.join('\\r\\n') });
  };
})();`;

export async function lossyForwarder(pages: Page[], seed = 1): Promise<LossyForwarder> {
  let state = seed >>> 0 || 1;
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const sockets: Socket[] = [];
  let paths: { dead: boolean }[] = [];
  let closed = false;
  const forwarder: LossyForwarder = { loss: 0, delayMs: 0, stats: { relayed: 0, dropped: 0 }, cut: () => { for (const p of paths) p.dead = true; paths = []; }, close: () => { closed = true; sockets.forEach(s => s.close()); } };
  const pass = (path: { dead: boolean }, from: number) => { if (path.dead || random() < (typeof forwarder.loss === 'number' ? forwarder.loss : forwarder.loss[from]!)) { forwarder.stats.dropped++; return false; } forwarder.stats.relayed++; return true; };
  const later = (from: number, send: () => void) => {
    const go = () => { if (!closed) send(); }, ms = typeof forwarder.delayMs === 'number' ? forwarder.delayMs : forwarder.delayMs[from]!;
    if (ms > 0) setTimeout(go, ms); else go();
  };
  const bind = (s: Socket) => new Promise<number>(resolve => s.bind(0, '127.0.0.1', () => resolve(s.address().port)));

  const ports = new Map<string, Promise<number>>();
  for (const [side, page] of pages.entries()) {
    await page.addInitScript(REWRITE_CANDIDATES);
    await page.exposeFunction('__wbProxyFor', (ip: string, port: number) => {
      const key = `${ip}:${port}`;
      let p = ports.get(key);
      if (!p) {
        // `listen`: the local browser sends here, thinking it is the remote one. `out`: the datagrams go on from here to the real remote.
        const path = { dead: false };
        paths.push(path);
        let local: { address: string; port: number } | undefined;
        const listen: Socket = createSocket('udp4', (msg, rinfo) => { local = rinfo; if (pass(path, side)) later(side, () => out.send(msg, port, ip)); });
        const out: Socket = createSocket('udp4', msg => { if (local && pass(path, 1 - side)) later(1 - side, () => listen.send(msg, local!.port, local!.address)); });
        sockets.push(listen, out);
        p = Promise.all([bind(out), bind(listen)]).then(([, l]) => l);
        ports.set(key, p);
      }
      return p;
    });
  }
  return forwarder;
}
