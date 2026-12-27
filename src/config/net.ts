import { MATCH_CHECKPOINT_STRIDE } from '@wobble/shared/protocol';

/** Browser ICE configuration. Long-lived TURN secrets never belong here. */
export interface IceServer { urls: string | string[]; username?: string; credential?: string }
/** Direct-connect fallback; signaling adds short-lived TURN credentials at pairing. Tests use this STUN-only list. */
export const ICE_SERVERS: readonly IceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
/**
 * Whether friends can watch a private match (#2895). While they cannot, a host is not asked who may watch, and nothing is sent:
 * the server must not read a choice that nobody saw. The slice that lets friends watch turns it on. A constant, so that the build
 * leaves out what it guards.
 */
export const FRIENDS_CAN_WATCH: boolean = false;
/** `connectPeer` gives up this long after the call. */
export const CONNECT_TIMEOUT_MS = 15_000;
/** The signaling WebSocket on the app's own origin; Caddy and the Vite dev server strip the `/api` prefix. */
export const SIGNAL_PATH = '/api/signal';
export { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@wobble/shared/protocol';
/** Every 4th stride: one server checkpoint per 2 s of play at speed 1 (design 9.9). */
export const CHECKPOINT_STRIDES = 4;
/**
 * The last tick (index) a seat must have verified before a ranked 0:0 departure counts (#1332): the server rates it only with
 * a mutual state. A quit (menu leave, or a received `leave`) uploads the leaver's final checkpoint, which links the first stride
 * (ticks 0..29). A silent leaver (closed tab, lost network) sends only periodic checkpoints, the first one after tick 119.
 */
export const DEPARTURE_VERIFIED = { quit: MATCH_CHECKPOINT_STRIDE - 1, silent: MATCH_CHECKPOINT_STRIDE * CHECKPOINT_STRIDES - 1 } as const;
/** A quick-match search that found nobody this long after the first click offers a shared link and a bot match. */
export const QUICK_ALTERNATIVES_MS = 20_000;
/** A match found while the player plays the bot waits this long for "SPIELEN"; without an answer the search queues again. */
export const QUICK_ACCEPT_MS = 15_000;
/** One player's total confirmed pause allowance across every set. */
export const PAUSE_BUDGET_MS = 30_000;
/** Confirmed scoreless matches end without statistics after this wait. */
export const SCORELESS_ABANDON_MS = 15_000;
/** A continuous confirmed pause forfeits the match after the first point. */
export const PAUSE_ABANDON_MS = 60_000;
/** After the link dropped, both sides have this long to find each other again in the same room. */
export const RECONNECT_MS = 60_000;
/** After a side settled `over`, how long it still relinks and answers `sync`: the peer may lack its final checkpoint. */
export const OVER_GRACE_MS = 15_000;
/** Offline and scheduling gaps between the two peers' clocks that an honest claim can show; the guest allows this much when checking one. */
export const PEER_CLOCK_SLACK_MS = 3_000;

/** How the two devices reach each other, in the words a player reads: never an address (#2967). */
export interface LinkPath { kind: 'lan' | 'net' | 'relay' | 'unknown'; transport: 'udp' | 'tcp' | null }
