import type { BallId } from '../config/balls';
import type { RuleInputs } from '../config/rules';
import type { Daytime, SeasonId } from '../config/sky';
import type { TeamPlace } from '../config/team';
import { REACTION_IDS, type ReactionId } from '../config/reactions';
import type { AfkEvidence } from '../sim/afk-decision';
import { isFrame } from '../sim/input-frame';
import type { InputFrame } from '../sim/types';
import { MATCH_LOG_TICKS, bool, int, list, lit, nullable, num, opt, obj, pair, str, tagged, unchecked, variant, type Check } from '@wobble/shared/protocol';
import type { EventPlaylist, Spectators } from '@wobble/shared/protocol';

/** What one side shows the other: shape-checked only, an unknown skin id is dropped later by `resolveSkin`. */
/** `country` (`XX` = unknown) and `level` (null = unknown) are display-only peer claims: never part of the checksum, rules, rewards or accounts. */
export interface Cosmetics { ball: BallId; name: string; color: string; skin: { id: string; parts: string[] }; country: string; level: number | null;
  /** The player's public profile id (#2365), only for a signed-in board profile: the replay links the name to `#/p/<id>`. */
  publicId?: string }
export type RejectReason = 'version' | 'invalid';
/** Why a side stopped sampling: it opened the pause menu, or the window lost focus. */
export type PauseReason = 'menu' | 'focus';

/** `held` is the part of `elapsed` spent while both sides were paused: the auto-end countdown does not run then, the pause budget does. */
export interface PauseAccount { reason: PauseReason | null; used: number; elapsed: number; held: number; seq: number }
export interface PauseSnapshot { serial: number; rev: number; accounts: [PauseAccount, PauseAccount]; point: boolean }
export interface PauseTerminal { id: number; winner: 0 | 1 | null; reason: 'forfeit' | 'scoreless' | 'simultaneous' }
export type PauseWire = { match: number } & (
  | { t: 'pause-intent'; seq: number; reason: PauseReason | null; point: boolean }
  | ({ t: 'pause-state' } & PauseSnapshot)
  | { t: 'pause-state-ack'; rev: number; seq: number; point: boolean }
  | { t: 'pause-point' }
  | { t: 'pause-sync'; seq: number; reason: PauseReason | null; point: boolean; serial: number; reply?: boolean; result?: PauseTerminal | null }
  | { t: 'pause-end-request'; rev: number; seq: number }
  | { t: 'pause-expire'; rev: number; seq: number }
  | { t: 'pause-prepare'; rev: number; result: PauseTerminal }
  | { t: 'pause-accept'; rev: number }
  | { t: 'pause-commit'; result: PauseTerminal }
);

/** Host to guest: how long each side has been inactive, as the host measures it. Elapsed times, never absolute clocks: peers' clocks differ. */
export const AFK_WIRE_VERSION = 1;
export interface AfkWire { t: 'afk-state'; v: typeof AFK_WIRE_VERSION; match: number; serial: number; elapsed: [number, number] }
/** The real score both peers read at the agreed cutoff tick (the type lives with the shared AFK rule in the sim layer). */
export type { AfkEvidence };
/** AFK settlement, control plane: the idle side reports its crossing tick, the host proposes a future cutoff, both read the score there, the host commits. */
export type AfkSettleWire = { match: number } & (
  | { t: 'afk-cross'; tick: number }
  | { t: 'afk-prepare'; epoch: number; cutoff: number; deadlines: [number | null, number | null] }
  | { t: 'afk-evidence'; epoch: number; evidence: AfkEvidence }
  | { t: 'afk-commit'; epoch: number; evidence: AfkEvidence }
  | { t: 'afk-cancel'; epoch: number }
);
/** Everything two lockstep peers say to each other: plain, structured-cloneable objects. */
export type NetMsg =
  | PauseWire
  | AfkWire
  | AfkSettleWire
  | { t: 'input'; tick: number; frame: InputFrame }
  /** At the end of `tick`: `sum` = `checksumMatch` then, `inputs` = hash of the frames run since the previous checkpoint. */
  | { t: 'checksum'; tick: number; sum: number; inputs: number }
  /** Host to guest, first message: everything the match is built from. */
  | { t: 'hello'; build: string; rules: RuleInputs; seed: number; cosmetics: Cosmetics;
      /** The host's opening light and the seasons for the match. */
      daytime: Daytime; seasons: SeasonId[];
      /** The host's invite token; a guest that came through the room link answers with a hash of it (`welcome.linkJoin`). */
      invite?: string; playlist?: EventPlaylist;
      /** The server match ticket the host took for this match (#1329); `seed` is its seed. The guest joins it before `welcome`. */
      ticket?: string;
      /** Who may watch this match, as the host chose it (#2895): shown to the guest, no rule. Absent: the host was not asked. */
      spectators?: Spectators }
  /** `linkJoin.id`: `inviteHash(guest profile id, hello.invite)`; only a guest that joined through `?room=CODE` sends it. */
  | { t: 'welcome'; cosmetics: Cosmetics; linkJoin?: { id: string } }
  | { t: 'reject'; reason: RejectReason }
  /** Emoji reaction, out of band: never part of the input stream, checksums or replays. */
  | { t: 'react'; match: number; id: ReactionId }
  | { t: 'ping'; n: number }
  | { t: 'pong'; n: number }
  | { t: 'netPing'; n: number; match?: number }
  | { t: 'netPong'; n: number; match?: number }
  /** Quick match, guest to host, after the handshake: the guest's player wants this match. The host starts once it wants it too. */
  | { t: 'accept' }
  /** Host to guest, last handshake message: the match begins, inputs are delayed by `delay` frames. */
  | { t: 'start'; delay: number; maxPredictionTicks: number }
  /**
   * The line-up of a match of two against two (#3000), after `welcome` and before `start`: `seats` are the places of host and guest.
   * From the guest it is a wish for `seats[1]`; from the host it is the line-up that holds. The last one before `start` is played.
   */
  | { t: 'lineup'; seats: [TeamPlace, TeamPlace]; level: number }
  /** This side gives up without statistics. The receiver picks its own end message: the peer cannot steer it. */
  | { t: 'leave'; match: number }
  /**
   * This side gives up the match and keeps the link for the end screen and a rematch. The sender loses; the receiver ends the
   * match as a departure the sender caused and picks its own end text: the message carries no result, score or winner.
   */
  | { t: 'giveUp'; match: number }
  /**
   * This side settled `over`: it has the checkpoint of the deciding tick from the other side, and the channel is ordered, so
   * the other side already holds this side's. A link loss after that needs no relink. An old peer drops the unknown message.
   */
  | { t: 'settled'; match: number }
  /**
   * First message on a new link after a loss: `next` = the next tick this side runs, `remoteNext` = the first peer tick it lacks,
   * `verified` = its `verifiedThrough`. The other side sends missing frames; PauseWire reconciles control state separately.
   */
  | { t: 'sync'; match: number; next: number; remoteNext: number; verified: number }
  /**
   * The answer to a `sync` with `next` 0 (#2964): a page that lost the match (closed tab, crash) asks for it. The inputs both sides
   * sampled, as this side has them, in parts of `n` ticks from `from`: `host` and `guest` are how many each side has in all,
   * `verified` is this side's `verifiedThrough`, `body` the replay text of the part. Only inputs: no name, no result.
   */
  | { t: 'history'; match: number; from: number; n: number; host: number; guest: number; verified: number; body: string };

/** Longest `body` of one `history` message; a message on the link may have 16,384 characters. */
export const HISTORY_BODY_CHARS = 12_288;

const ELAPSED_MAX = 3_600_000;
const count = (max = Number.MAX_SAFE_INTEGER) => int(0, max);
const reason = lit<PauseReason>('menu', 'focus');
const terminal: Check<PauseTerminal> = obj<PauseTerminal>({ id: count(), winner: nullable(lit<0 | 1>(0, 1)), reason: lit('forfeit', 'scoreless', 'simultaneous') });
const account: Check<PauseAccount> = obj<PauseAccount>({ reason: nullable(reason), used: num(0), elapsed: num(0), held: num(0), seq: count() });
const evidence: Check<AfkEvidence> = obj<AfkEvidence>({
  sets: pair(count(100)), score: pair(count(1000)), setScores: list(pair(count(1000)), 100),
});
/** `match` binds a message to one match (its seed, `newSeed()` is never negative); comparing it with the running one is the receiver's job. */
const match = count();

/**
 * One check per `NetMsg` variant. Every value range a current build can send is in here, so a handler gets a
 * message it need not shape-check. The handshake messages (`hello`, `welcome`, `start`, `reject`'s reason) are the
 * exception: the handshake validates their bodies because a bad body is answered with `reject`, and a version
 * mismatch must win over a changed shape. A guard that drops them would turn a clear reject into a timeout.
 */
const NET_MSG = tagged<NetMsg, 't'>('t', {
  'pause-intent': variant({ match, seq: count(), reason: nullable(reason), point: bool }),
  'pause-state': variant({ match, serial: count(), rev: count(), accounts: pair(account), point: bool }),
  'pause-state-ack': variant({ match, rev: count(), seq: count(), point: bool }),
  'pause-point': variant({ match }),
  'pause-sync': variant({ match, seq: count(), reason: nullable(reason), point: bool, serial: count(), reply: opt(bool), result: opt(nullable(terminal)) }),
  'pause-end-request': variant({ match, rev: count(), seq: count() }),
  'pause-expire': variant({ match, rev: count(), seq: count() }),
  'pause-prepare': variant({ match, rev: count(), result: terminal }),
  'pause-accept': variant({ match, rev: count() }),
  'pause-commit': variant({ match, result: terminal }),
  'afk-state': variant({ v: lit(AFK_WIRE_VERSION), match, serial: count(), elapsed: pair(num(0, ELAPSED_MAX)) }),
  'afk-cross': variant({ match, tick: count() }),
  'afk-prepare': variant({ match, epoch: count(), cutoff: count(), deadlines: pair(nullable(num(0))) }),
  'afk-evidence': variant({ match, epoch: count(), evidence }),
  'afk-commit': variant({ match, epoch: count(), evidence }),
  'afk-cancel': variant({ match, epoch: count() }),
  input: variant({ tick: count(), frame: isFrame }),
  checksum: variant({ tick: count(), sum: count(0xffffffff), inputs: count(0xffffffff) }),
  hello: variant({ build: str(), rules: unchecked(), seed: unchecked(), daytime: unchecked(), seasons: unchecked(), cosmetics: unchecked(), invite: unchecked(), playlist: unchecked(), ticket: unchecked(), spectators: unchecked() }),
  welcome: variant({ cosmetics: unchecked(), linkJoin: unchecked() }),
  reject: variant({ reason: str() as Check<RejectReason> }),
  react: variant({ match, id: lit<ReactionId>(...REACTION_IDS) }),
  ping: variant({ n: count() }),
  pong: variant({ n: count() }),
  netPing: variant({ n: count(), match: opt(count()) }),
  netPong: variant({ n: count(), match: opt(count()) }),
  accept: variant({}),
  start: variant({ delay: unchecked(), maxPredictionTicks: unchecked() }),
  lineup: variant({ seats: pair(lit<TeamPlace>(0, 1, 2, 3)), level: count(9) }),
  leave: variant({ match }),
  giveUp: variant({ match }),
  settled: variant({ match }),
  sync: variant({ match, next: count(), remoteNext: count(), verified: int(-1) }),
  history: variant({ match, from: count(MATCH_LOG_TICKS), n: count(MATCH_LOG_TICKS), host: count(MATCH_LOG_TICKS), guest: count(MATCH_LOG_TICKS), verified: int(-1, MATCH_LOG_TICKS), body: str(0, HISTORY_BODY_CHARS) }),
});

/** A decoded peer message as a `NetMsg`, or null when it is not one of the variants or a field is out of shape or range. Never throws. */
export const parseNetMsg = (raw: unknown): NetMsg | null => (NET_MSG(raw) ? raw : null);
export const isPauseWire = (m: NetMsg): m is PauseWire => m.t.startsWith('pause-');
export const isAfkSettle = (m: NetMsg): m is AfkSettleWire => m.t.startsWith('afk-') && m.t !== 'afk-state';
