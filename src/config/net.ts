/** STUN only: no TURN relay, so two peers behind symmetric NATs cannot connect (out of scope for slice 2). */
export const ICE_SERVERS: readonly { urls: string }[] = [{ urls: 'stun:stun.l.google.com:19302' }];
/** `connectPeer` gives up this long after the call. */
export const CONNECT_TIMEOUT_MS = 15_000;
/** The signaling WebSocket on the app's own origin; Caddy and the Vite dev server strip the `/api` prefix. */
export const SIGNAL_PATH = '/api/signal';
/** The characters of a room code (no 0, 1, I, O) and its length: the server hands them out, the lobby checks what was typed. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;
