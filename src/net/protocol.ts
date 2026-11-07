import type { BallId } from '../config/balls';
import type { RuleInputs } from '../config/rules';
import type { InputFrame } from '../sim/types';

/** What one side shows the other: shape-checked only, an unknown skin id is dropped later by `resolveSkin`. */
/** `country` (`XX` = unknown) and `level` (null = unknown) are display-only peer claims: never part of the checksum, rules, rewards or accounts. */
export interface Cosmetics { ball: BallId; name: string; color: string; skin: { id: string; parts: string[] }; country: string; level: number | null }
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
const AFK_ELAPSED_MAX = 3_600_000;
/** Shape-checks an untrusted message; null = not a current AfkWire. The match binding is the caller's to compare. */
export function parseAfkWire(raw: unknown): AfkWire | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  if (m.t !== 'afk-state' || m.v !== AFK_WIRE_VERSION || !Number.isInteger(m.match) || !Number.isInteger(m.serial) || (m.serial as number) < 0) return null;
  const e = m.elapsed;
  if (!Array.isArray(e) || e.length !== 2 || !e.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= AFK_ELAPSED_MAX)) return null;
  return { t: 'afk-state', v: AFK_WIRE_VERSION, match: m.match as number, serial: m.serial as number, elapsed: [e[0] as number, e[1] as number] };
}

/** Everything two lockstep peers say to each other: plain, structured-cloneable objects. */
export type NetMsg =
  | PauseWire
  | AfkWire
  | { t: 'input'; tick: number; frame: InputFrame }
  /** At the end of `tick`: `sum` = `checksumMatch` then, `inputs` = hash of the frames run since the previous checkpoint. */
  | { t: 'checksum'; tick: number; sum: number; inputs: number }
  /** Host to guest, first message: everything the match is built from. */
  | { t: 'hello'; build: string; rules: RuleInputs; seed: number; cosmetics: Cosmetics;
      /** The host's invite token; a guest that came through the room link answers with a hash of it (`welcome.linkJoin`). */
      invite?: string }
  /** `linkJoin.id`: `inviteHash(guest profile id, hello.invite)`; only a guest that joined through `?room=CODE` sends it. */
  | { t: 'welcome'; cosmetics: Cosmetics; linkJoin?: { id: string } }
  | { t: 'reject'; reason: RejectReason }
  | { t: 'ping'; n: number }
  | { t: 'pong'; n: number }
  | { t: 'netPing'; n: number; match?: number }
  | { t: 'netPong'; n: number; match?: number }
  /** Quick match, guest to host, after the handshake: the guest's player wants this match. The host starts once it wants it too. */
  | { t: 'accept' }
  /** Host to guest, last handshake message: the match begins, inputs are delayed by `delay` frames. */
  | { t: 'start'; delay: number; maxPredictionTicks: number }
  /** Legacy transport messages; current matches accept only the bound, ordered PauseWire controls. */
  | { t: 'pause'; reason: PauseReason }
  | { t: 'resume' }
  /**
   * This side gives up without statistics. Unbound legacy messages are ignored.
   */
  | { t: 'leave'; match?: number; lapsed?: boolean }
  /**
   * First message on a new link after a loss: `next` = the next tick this side runs, `verified` = its `verifiedThrough`,
   * The other side sends missing frames; PauseWire reconciles control state separately.
   */
  | { t: 'sync'; match?: number; next: number; remoteNext?: number; verified?: number; pause?: PauseReason | null };
