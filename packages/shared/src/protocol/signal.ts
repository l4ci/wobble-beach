/** Room codes: 4 characters, no 0/O/1/I so a code survives being read aloud. */
import { isObj, lit, opt, str, tagged, variant, type Check } from './check';
/** Largest signaling message the server takes, in bytes. An SDP is a few KiB. */
export const SIGNAL_MAX_BYTES = 16 * 1024;

/**
 * How long the server keeps a room with one member that sends nothing. A host waiting alone cannot refresh it, so the
 * client's host wait reads this too and never outlasts the room.
 */
export const SIGNAL_IDLE_MS = 5 * 60_000;

/** Longest host name a `create` may carry; the same limit as a profile name in the handshake. */
export const SIGNAL_NAME_MAX = 18;
export type SignalLang = 'de' | 'en';
export type SignalRole = 'host' | 'guest';
export const SIGNAL_ERROR_CODES = ['not-found', 'full', 'too-large', 'bad-request', 'queue-full', 'expired'] as const;
export type SignalErrorCode = typeof SIGNAL_ERROR_CODES[number];
/** Longest seat token a `join` may carry. */
export const SIGNAL_SEAT_MAX = 64;
/** Longest build id a `quick` message may carry. */
export const SIGNAL_BUILD_MAX = 64;

/** What one side tells the other while they look for a route: a session description or an ICE candidate. */
export type SignalPayload =
  /** `listener`: in a rejoin, the `ready` this offer answers; a guest answers only the offer for its current listener. */
  | { kind: 'offer'; sdp: string; listener?: number }
  | { kind: 'answer'; sdp: string }
  | { kind: 'ice'; candidate: unknown }
  /**
   * A reconnecting guest has opened a new listener and waits for an offer to it: the host in the room makes one, whatever
   * it offered before. Every `ready` names a new listener. Nobody leaves the room for this.
   */
  | { kind: 'ready'; listener: number };

/** Client to server. */
export type ClientMsg =
  /** `name` and `lang` are optional (old clients send neither): the host's display name and UI language, shown in the link preview. */
  | { t: 'create'; name?: string; lang?: SignalLang }
  /** `seat`: the token the server gave this client for the room (`room` or `joined`); it is how a returning player takes back the seat it lost. */
  | { t: 'join'; code: string; seat?: string }
  /** Atomic quick match: join the room that waits for this build, or open a listed one. Answered with `joined` or `room`. */
  | { t: 'quick'; build: string }
  | { t: 'signal'; data: SignalPayload }
  /** The host says whether a match runs in the room. The server holds a seat lost with its socket only while it does; a room whose host never says so (an older client) holds it always. */
  | { t: 'match'; running: boolean }
  | { t: 'leave' };

/** Server to client. A relayed `signal` arrives as sent. */
export type ServerMsg =
  /** `seat`: a secret token for the seat this client holds (the server always sends it); the server hands the freed seat back only to a `join` that carries it. */
  | { t: 'room'; code: string; seat?: string }
  | { t: 'joined'; code: string; role: SignalRole; seat?: string }
  | { t: 'peer-joined' }
  | { t: 'peer-left' }
  | { t: 'signal'; data: SignalPayload }
  | { t: 'error'; code: SignalErrorCode };

export type SignalMsg = ClientMsg | ServerMsg;

const SIGNAL_PAYLOAD = tagged<SignalPayload, 'kind'>('kind', {
  offer: (v): v is Extract<SignalPayload, { kind: 'offer' }> => isObj(v) && typeof v.sdp === 'string' && (v.listener === undefined || typeof v.listener === 'number'),
  answer: (v): v is Extract<SignalPayload, { kind: 'answer' }> => isObj(v) && typeof v.sdp === 'string',
  ice: (v): v is Extract<SignalPayload, { kind: 'ice' }> => isObj(v) && 'candidate' in v,
  ready: (v): v is Extract<SignalPayload, { kind: 'ready' }> => isObj(v) && typeof v.listener === 'number',
});
const SERVER_MSG: Check<ServerMsg> = tagged<ServerMsg, 't'>('t', {
  room: variant({ code: str(), seat: opt(str()) }),
  joined: variant({ code: str(), role: lit<SignalRole>('host', 'guest'), seat: opt(str()) }),
  'peer-joined': variant({}),
  'peer-left': variant({}),
  signal: variant({ data: SIGNAL_PAYLOAD }),
  error: variant({ code: lit(...SIGNAL_ERROR_CODES) }),
});

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

/** The name in a `create`: trimmed, control characters stripped, 1 to `SIGNAL_NAME_MAX` characters; undefined otherwise. */
function cleanName(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const name = v.replace(CONTROL_CHARS, '').trim();
  return name.length >= 1 && name.length <= SIGNAL_NAME_MAX ? name : undefined;
}

/** The client message in `raw`, or null when it is not JSON or not one of the five shapes. */
export function parseClientMsg(raw: string): ClientMsg | null {
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!isObj(v)) return null;
  switch (v.t) {
    case 'leave': return { t: 'leave' };
    case 'match': return typeof v.running === 'boolean' ? { t: 'match', running: v.running } : null;
    case 'create': {
      const name = cleanName(v.name);
      const lang = v.lang === 'de' || v.lang === 'en' ? v.lang : undefined;
      return { t: 'create', ...(name !== undefined && { name }), ...(lang !== undefined && { lang }) };
    }
    case 'join': return typeof v.code === 'string' ? { t: 'join', code: v.code, ...(typeof v.seat === 'string' && v.seat.length <= SIGNAL_SEAT_MAX && { seat: v.seat }) } : null;
    case 'quick': return typeof v.build === 'string' && v.build.length >= 1 && v.build.length <= SIGNAL_BUILD_MAX ? { t: 'quick', build: v.build } : null;
    case 'signal': return SIGNAL_PAYLOAD(v.data) ? { t: 'signal', data: v.data } : null;
    default: return null;
  }
}

/** The server message in `raw`, or null when it is not JSON or not one of the six shapes. */
export function parseServerMsg(raw: string): ServerMsg | null {
  try { const v: unknown = JSON.parse(raw); return SERVER_MSG(v) ? v : null; } catch { return null; }
}
