import { connectPeer, type PeerLink } from '../../src/net/webrtc';
import { connectSignaling } from '../../src/net/signaling';

// Enforce TURN in the fixture; production still decides its normal ICE policy.
const params = new URLSearchParams(location.search);
const direct = params.has('direct');
const NativePeer = globalThis.RTCPeerConnection;
globalThis.RTCPeerConnection = class extends NativePeer {
  constructor(config?: RTCConfiguration) {
    super({ ...config, iceTransportPolicy: direct ? 'all' : 'relay' });
  }
};

let link: PeerLink | undefined;
let code: string | undefined;
let error: string | undefined;
const usernames = new Set<string>();
const received: number[] = [];

const harness = {
  /** `start('host')` makes a room; `start('guest', code)` joins it. */
  start(...seat: ['host'] | ['guest', string]): void {
    const signaling = connectSignaling(`ws://${location.host}/signal`);
    signaling.onMessage(msg => {
      if ('ice' in msg && Array.isArray(msg.ice)) {
        for (const server of msg.ice) if (server.username) usernames.add(server.username);
      }
    });
    const iceServers = direct ? [{ urls: `stun:203.0.113.2:${params.get('turnPort')}` }] : [];
    const common = { signaling, iceServers, turn: {}, timeoutMs: 15_000, keepSignaling: true };
    void connectPeer(seat[0] === 'guest' ? { ...common, role: 'guest', code: seat[1] } : { ...common, role: 'host', onRoom: room => { code = room; } }).then(result => {
      link = result;
      result.channel.onMessage(msg => {
        if (msg.t === 'ping') { received.push(msg.n); result.channel.send({ t: 'pong', n: msg.n }); }
        else if (msg.t === 'pong') received.push(msg.n);
      });
    }).catch(reason => { error = String(reason); });
  },
  status: () => ({ code, error, connected: !!link, credentialCount: usernames.size, received }),
  pairType: () => link?.pairType(),
  send: (n: number) => link?.channel.send({ t: 'ping', n }),
};

declare global { interface Window { turnHarness: typeof harness } }
window.turnHarness = harness;
