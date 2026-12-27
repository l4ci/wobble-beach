import type { guestHandshake as Guest, hostHandshake as Host } from './handshake';
import type { connectPeer as Connect } from './webrtc';

/** The code that opens a connection and agrees on a match. It loads after the menu (#2980), before any attempt opens its transport. */
export interface ConnectionCode { connectPeer: typeof Connect; hostHandshake: typeof Host; guestHandshake: typeof Guest }

let code: ConnectionCode | null = null;
/** Installs the loaded code; `null` takes it away again (tests). */
export function installConnection(c: ConnectionCode | null): void { code = c; }
function loaded(): ConnectionCode {
  if (!code) throw new Error('The connection code is not loaded');
  return code;
}

export const connectPeer: typeof Connect = options => loaded().connectPeer(options);
export const hostHandshake: typeof Host = options => loaded().hostHandshake(options);
export const guestHandshake: typeof Guest = options => loaded().guestHandshake(options);
