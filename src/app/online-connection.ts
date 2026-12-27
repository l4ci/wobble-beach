/** The code that opens a connection and agrees on a match, in its own chunk (#2980); the loader installs it into `net/connection`. */
import { guestHandshake, hostHandshake } from '../net/handshake';
import { connectPeer } from '../net/webrtc';
import type { ConnectionCode } from '../net/connection';

export const connection: ConnectionCode = { connectPeer, hostHandshake, guestHandshake };
