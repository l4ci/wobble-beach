/** Room codes: 4 characters, no 0/O/1/I so a code survives being read aloud. */
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../config/net';
export { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH };
/** Largest signaling message the server takes, in bytes. An SDP is a few KiB. */
export const SIGNAL_MAX_BYTES = 16 * 1024;

/** Longest host name a `create` may carry; the same limit as a profile name in the handshake. */
export const SIGNAL_NAME_MAX = 18;
export type SignalLang = 'de' | 'en';
export type SignalRole = 'host' | 'guest';
export type SignalErrorCode = 'not-found' | 'full' | 'too-large' | 'bad-request' | 'queue-full';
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
  | { t: 'join'; code: string }
  /** Atomic quick match: join the room that waits for this build, or open a listed one. Answered with `joined` or `room`. */
  | { t: 'quick'; build: string }
  | { t: 'signal'; data: SignalPayload }
  | { t: 'leave' };

/** Server to client. A relayed `signal` arrives as sent. */
export type ServerMsg =
  | { t: 'room'; code: string }
  | { t: 'joined'; code: string; role: SignalRole }
  | { t: 'peer-joined' }
  | { t: 'peer-left' }
  | { t: 'signal'; data: SignalPayload }
  | { t: 'error'; code: SignalErrorCode };

export type SignalMsg = ClientMsg | ServerMsg;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function isPayload(v: unknown): v is SignalPayload {
  if (!isObject(v)) return false;
  if (v.kind === 'offer') return typeof v.sdp === 'string' && (v.listener === undefined || typeof v.listener === 'number');
  if (v.kind === 'answer') return typeof v.sdp === 'string';
  if (v.kind === 'ready') return typeof v.listener === 'number';
  return v.kind === 'ice' && 'candidate' in v;
}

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
  if (!isObject(v)) return null;
  switch (v.t) {
    case 'leave': return { t: 'leave' };
    case 'create': {
      const name = cleanName(v.name);
      const lang = v.lang === 'de' || v.lang === 'en' ? v.lang : undefined;
      return { t: 'create', ...(name !== undefined && { name }), ...(lang !== undefined && { lang }) };
    }
    case 'join': return typeof v.code === 'string' ? { t: 'join', code: v.code } : null;
    case 'quick': return typeof v.build === 'string' && v.build.length >= 1 && v.build.length <= SIGNAL_BUILD_MAX ? { t: 'quick', build: v.build } : null;
    case 'signal': return isPayload(v.data) ? { t: 'signal', data: v.data } : null;
    default: return null;
  }
}

/** The server message in `raw`, or null when it is not one of the six shapes. */
export function parseServerMsg(raw: string): ServerMsg | null {
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!isObject(v)) return null;
  switch (v.t) {
    case 'peer-joined': case 'peer-left': return { t: v.t };
    case 'room': return typeof v.code === 'string' ? { t: 'room', code: v.code } : null;
    case 'joined': return typeof v.code === 'string' && (v.role === 'host' || v.role === 'guest') ? { t: 'joined', code: v.code, role: v.role } : null;
    case 'signal': return isPayload(v.data) ? { t: 'signal', data: v.data } : null;
    case 'error': return v.code === 'not-found' || v.code === 'full' || v.code === 'too-large' || v.code === 'bad-request' || v.code === 'queue-full' ? { t: 'error', code: v.code } : null;
    default: return null;
  }
}
