import { isEventPlaylist, isWeeklyEventDescriptor, type EventPlaylist, type WeeklyEventDescriptor } from '../weekly-event';
/** Room codes: 4 characters, no 0/O/1/I so a code survives being read aloud. */
import { isIceReply, isStunUrls, type IceServerEntry } from './ice';
import { isMatchTicket, type MatchTicket } from './match';
import { exact, int, isObj, lit, opt, str, tagged, unchecked, variant, type Check } from './check';
import { playerName } from './player-name';
import { isSpectators, parseWatchPlayerMsg, type Spectators, type WatchAsk, type WatchCount, type WatchPlayerMsg } from './watch';
/** Largest signaling message the server takes, in bytes. An SDP is a few KiB. */
export const SIGNAL_MAX_BYTES = 16 * 1024;

/**
 * How long the server keeps a room with one member that sends nothing. A host waiting alone cannot refresh it, so the
 * client's host wait reads this too and never outlasts the room.
 */
export const SIGNAL_IDLE_MS = 5 * 60_000;
/** Close code of a signaling socket whose seat a newer connection took (#3210): do not connect again with that seat. */
export const SIGNAL_REPLACED = 4409;

/** First start for a pair admitted before reset: 15s acceptance + 15s handshake + 15s scheduling margin. */
export const EVENT_ADMISSION_GRACE_MS = 45_000;

export type SignalLang = 'de' | 'en';
export type SignalRole = 'host' | 'guest';
export const SIGNAL_ERROR_CODES = ['not-found', 'full', 'too-large', 'bad-request', 'queue-full', 'expired', 'event-expired', 'event-unavailable', 'ranked-pass', 'ranked-failed'] as const;
export type SignalErrorCode = typeof SIGNAL_ERROR_CODES[number];
/** Longest seat token a `join` may carry. */
export const SIGNAL_SEAT_MAX = 64;
/** Longest build id a `quick` message may carry. */
export const SIGNAL_BUILD_MAX = 64;
/** Longest ranked pass a `ranked` message may carry. */
export const SIGNAL_PASS_MAX = 64;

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
  /** `playtest` (#2982): a room with the moves, so that a server without the playtest can refuse it. Sent only to a server that says it has one. */
  | { t: 'create'; name?: string; lang?: SignalLang; turnUser?: string; playlist?: EventPlaylist; playtest?: true }
  /** `seat`: the token the server gave this client for the room (`room` or `joined`); it is how a returning player takes back the seat it lost. */
  | { t: 'join'; code: string; seat?: string; turnUser?: string }
  /** Atomic quick match: join the room that waits for this build, or open a listed one. Answered with `joined` or `room`. */
  /** `playtest` (#2982): a queue of its own, for players who try the moves; never together with a playlist. Sent only to a server that says it has one (`GET /playtest`). */
  | { t: 'quick'; build: string; turnUser?: string; playlist?: EventPlaylist; playtest?: true }
  /** Ranked queue (#1330): `pass` comes from `matchRankedPass`, single use. Answered with `room` or `joined`, then `ticket`; no playlist. */
  | { t: 'ranked'; build: string; pass: string; turnUser?: string }
  | { t: 'event-info' }
  | { t: 'playlist'; playlist: EventPlaylist }
  | { t: 'signal'; data: SignalPayload }
  /** The host says whether a match runs in the room. The server holds a seat lost with its socket only while it does; a room whose host never says so (an older client) holds it always. */
  | { t: 'match'; running: boolean }
  /** Request credentials only for a currently paired room member; the hint grants no membership. */
  | { t: 'turn'; turnUser?: string; request?: number }
  | WatchPlayerMsg
  /** The host of a custom match says who may watch (#2895), and in a tournament match both players do, where `none` of either counts. Only to a server that takes it (`spectators` in `room` and `joined`). It stays with the room. */
  | { t: 'spectators'; who: Spectators }
  | { t: 'leave' };

/** Server to client. A relayed `signal` arrives as sent. */
export type EventSignalMetadata = { playlist?: WeeklyEventDescriptor; serverTime?: number };

export type ServerMsg =
  /** `seat`: a secret token for the seat this client holds (the server always sends it); the server hands the freed seat back only to a `join` that carries it. */
  | ({ t: 'room'; code: string; seat?: string; /** This server takes `spectators` from its host. */ spectators?: true } & EventSignalMetadata)
  | ({ t: 'joined'; code: string; role: SignalRole; seat?: string; /** False: the join found the opponent seat empty. */ peer?: boolean; /** The host is away and was sent a message (#3210): wait this long for them. */ wait?: number; ice?: IceServerEntry[]; /** As in `room`, for a host and for both players of a tournament match. */ spectators?: true } & EventSignalMetadata)
  | ({ t: 'peer-joined'; ice?: IceServerEntry[] } & EventSignalMetadata)
  | { t: 'event-info'; playlist: WeeklyEventDescriptor; serverTime: number }
  | { t: 'playlist'; playlist: WeeklyEventDescriptor; serverTime: number }
  | { t: 'turn'; ice?: IceServerEntry[]; request?: number; turnUnavailable?: 'address' | 'global' }
  | { t: 'peer-left' }
  /** The ranked ticket of this seat, sent once both seats of a ranked room are paired and the server issued it. */
  | { t: 'ticket'; ticket: MatchTicket }
  /** To a player who waits in the ranked queue (#2926): whether somebody waits in the other mode now. No name and no number; an older client ignores it. */
  | { t: 'ranked-other'; waiting: boolean }
  | { t: 'signal'; data: SignalPayload }
  | WatchAsk
  | WatchCount
  /** First message on a socket, only from a server that switched the clock alignment off (`CLOCK_ALIGN`, #2925); a client that hears nothing aligns. */
  | { t: 'align'; on: boolean }
  /** Before anything else on a socket: where a client learns its own public address (#2935). It needs no login and no relay place. A server without one says nothing. */
  | { t: 'stun'; urls: string[] }
  | { t: 'error'; code: SignalErrorCode };

const SIGNAL_PAYLOAD = tagged<SignalPayload, 'kind'>('kind', {
  offer: (v): v is Extract<SignalPayload, { kind: 'offer' }> => isObj(v) && typeof v.sdp === 'string' && (v.listener === undefined || typeof v.listener === 'number'),
  answer: (v): v is Extract<SignalPayload, { kind: 'answer' }> => isObj(v) && typeof v.sdp === 'string',
  ice: (v): v is Extract<SignalPayload, { kind: 'ice' }> => isObj(v) && 'candidate' in v,
  ready: (v): v is Extract<SignalPayload, { kind: 'ready' }> => isObj(v) && typeof v.listener === 'number',
});
const SIGNAL_ICE: Check<IceServerEntry[]> = (v): v is IceServerEntry[] => isIceReply({ iceServers: v });
const timestamp: Check<number> = (v): v is number => typeof v === 'number' && Number.isFinite(v);
const eventMetadata = { playlist: opt(isWeeklyEventDescriptor), serverTime: opt(timestamp) };
const TAKES_SPECTATORS = opt(lit<true>(true));
const SERVER_MSG: Check<ServerMsg> = tagged<ServerMsg, 't'>('t', {
  room: variant({ code: str(), seat: opt(str()), spectators: TAKES_SPECTATORS, ...eventMetadata }),
  joined: variant({ code: str(), role: lit<SignalRole>('host', 'guest'), seat: opt(str()), peer: opt((v): v is boolean => typeof v === 'boolean'), wait: opt((v): v is number => typeof v === 'number'), ice: opt(SIGNAL_ICE), spectators: TAKES_SPECTATORS, ...eventMetadata }),
  'peer-joined': variant({ ice: opt(SIGNAL_ICE), ...eventMetadata }),
  'event-info': variant({ playlist: isWeeklyEventDescriptor, serverTime: timestamp }),
  playlist: variant({ playlist: isWeeklyEventDescriptor, serverTime: timestamp }),
  turn: variant({ ice: opt(SIGNAL_ICE), turnUnavailable: opt(lit('address', 'global')), request: opt((v): v is number => Number.isSafeInteger(v) && (v as number) >= 1) }),
  'peer-left': variant({}),
  ticket: variant({ ticket: isMatchTicket }),
  'ranked-other': variant({ waiting: (v): v is boolean => typeof v === 'boolean' }),
  signal: variant({ data: SIGNAL_PAYLOAD }),
  watch: (v): v is WatchAsk => isObj(v) && str(1, 64)(v.key) && (v.on === false || (v.on === true && lit('inputs', 'check')(v.as) && int(0)(v.from))),
  viewers: variant({ n: int(0) }),
  align: variant({ on: (v): v is boolean => typeof v === 'boolean' }),
  stun: variant({ urls: isStunUrls }),
  error: variant({ code: lit(...SIGNAL_ERROR_CODES) }),
});


function cleanPlaylist(value: unknown): EventPlaylist | null {
  return isEventPlaylist(value) ? {
    kind: value.kind, catalogVersion: value.catalogVersion, weekId: value.weekId, eventId: value.eventId,
  } : null;
}

/**
 * The top-level keys each client message may carry (#2475): a message with any other key is refused. Values stay with
 * `parseClientMsg` (an invalid optional field is dropped, not refused); nested `playlist` and `data` keep their own rules.
 */
const any = opt(unchecked());
const CLIENT_KEYS: Record<ClientMsg['t'], Check<object>> = {
  'event-info': exact({ t: any }),
  leave: exact({ t: any }),
  playlist: exact({ t: any, playlist: any }),
  turn: exact({ t: any, turnUser: any, request: any }),
  match: exact({ t: any, running: any }),
  create: exact({ t: any, turnUser: any, playlist: any, name: any, lang: any, playtest: any }),
  join: exact({ t: any, code: any, turnUser: any, seat: any }),
  quick: exact({ t: any, build: any, turnUser: any, playlist: any, playtest: any }),
  ranked: exact({ t: any, build: any, pass: any, turnUser: any }),
  signal: exact({ t: any, data: any }),
  spectators: exact({ t: any, who: any }),
  'watch-head': exact({ t: any, signedIn: any, head: any }),
  'watch-score': exact({ t: any, score: any }),
  'watch-account': exact({ t: any, signedIn: any }),
  'watch-end': exact({ t: any, ticks: any }),
  'watch-inputs': exact({ t: any, from: any, n: any, body: any, sum: any }),
  'watch-check': exact({ t: any, from: any, n: any, digest: any, sum: any }),
};

/** The client message in `raw`, or null when it is not JSON, not a client message or carries an unlisted top-level key. */
export function parseClientMsg(raw: string): ClientMsg | null {
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!isObj(v) || typeof v.t !== 'string' || !Object.hasOwn(CLIENT_KEYS, v.t) || !CLIENT_KEYS[v.t as ClientMsg['t']](v)) return null;
  const turnUser = typeof v.turnUser === 'string' && v.turnUser.length > 0 && v.turnUser.length <= 128 ? { turnUser: v.turnUser } : {};
  switch (v.t) {
    case 'event-info': return { t: 'event-info' };
    case 'playlist': {
      const playlist = cleanPlaylist(v.playlist);
      return playlist ? { t: 'playlist', playlist } : null;
    }
    case 'turn': return { t: 'turn', ...turnUser, ...(Number.isSafeInteger(v.request) && (v.request as number) >= 1 ? { request: v.request as number } : {}) };
    case 'leave': return { t: 'leave' };
    case 'match': return typeof v.running === 'boolean' ? { t: 'match', running: v.running } : null;
    case 'create': {
      const playlist = v.playlist === undefined ? undefined : cleanPlaylist(v.playlist);
      if (playlist === null || (v.playtest !== undefined && (v.playtest !== true || playlist))) return null;
      const name = playerName(v.name) ?? undefined;
      const lang = v.lang === 'de' || v.lang === 'en' ? v.lang : undefined;
      return { t: 'create', ...turnUser, ...(playlist ? { playlist } : {}), ...(name !== undefined && { name }), ...(lang !== undefined && { lang }), ...(v.playtest ? { playtest: true as const } : {}) };
    }
    case 'join': return typeof v.code === 'string' ? { t: 'join', code: v.code, ...turnUser, ...(typeof v.seat === 'string' && v.seat.length <= SIGNAL_SEAT_MAX && { seat: v.seat }) } : null;
    case 'quick': {
      const playlist = v.playlist === undefined ? undefined : cleanPlaylist(v.playlist);
      if (playlist === null || (v.playtest !== undefined && (v.playtest !== true || playlist))) return null;
      return typeof v.build === 'string' && v.build.length >= 1 && v.build.length <= SIGNAL_BUILD_MAX ? { t: 'quick', build: v.build, ...turnUser, ...(playlist ? { playlist } : {}), ...(v.playtest ? { playtest: true as const } : {}) } : null;
    }
    case 'ranked':
      return typeof v.build === 'string' && v.build.length >= 1 && v.build.length <= SIGNAL_BUILD_MAX && typeof v.pass === 'string' && v.pass.length >= 1 && v.pass.length <= SIGNAL_PASS_MAX
        ? { t: 'ranked', build: v.build, pass: v.pass, ...turnUser } : null;
    case 'signal': return SIGNAL_PAYLOAD(v.data) ? { t: 'signal', data: v.data } : null;
    case 'spectators': return isSpectators(v.who) ? { t: 'spectators', who: v.who } : null;
    case 'watch-head': case 'watch-score': case 'watch-account': case 'watch-end': case 'watch-inputs': case 'watch-check': return parseWatchPlayerMsg(v);
    default: return null;
  }
}

/** The server message in `raw`, or null when it is not JSON or not a server message. */
export function parseServerMsg(raw: string): ServerMsg | null {
  try { const v: unknown = JSON.parse(raw); return SERVER_MSG(v) && (!('playlist' in v) || v.playlist === undefined || timestamp(v.serverTime)) ? v : null; } catch { return null; }
}
