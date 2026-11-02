/** STUN only: no TURN relay, so two peers behind symmetric NATs cannot connect (out of scope for slice 2). */
export const ICE_SERVERS: readonly { urls: string }[] = [{ urls: 'stun:stun.l.google.com:19302' }];
/** `connectPeer` gives up this long after the call. */
export const CONNECT_TIMEOUT_MS = 15_000;
/** The signaling WebSocket on the app's own origin; Caddy and the Vite dev server strip the `/api` prefix. */
export const SIGNAL_PATH = '/api/signal';
