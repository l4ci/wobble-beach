import type { RuleInputs } from '../config/rules';
import type { InputFrame } from '../sim/types';

/** What one side shows the other: shape-checked only, an unknown skin id is dropped later by `resolveSkin`. */
export interface Cosmetics { name: string; color: string; skin: { id: string; parts: string[] } }
export type RejectReason = 'version' | 'invalid';
/** Why a side stopped sampling: it opened the pause menu, or the window lost focus. */
export type PauseReason = 'menu' | 'focus';

export interface PauseAccount { reason: PauseReason | null; used: number; elapsed: number; seq: number }
export interface PauseSnapshot { serial: number; rev: number; accounts: [PauseAccount, PauseAccount]; point: boolean }
export interface PauseTerminal { id: number; winner: 0 | 1 | null; reason: 'forfeit' | 'scoreless' | 'simultaneous' }
export type PauseWire = { match: number } & (
  | { t: 'pause-intent'; seq: number; reason: PauseReason | null; point: boolean }
  | ({ t: 'pause-state' } & PauseSnapshot)
  | { t: 'pause-state-ack'; rev: number; seq: number; point: boolean }
  | { t: 'pause-point' }
  | { t: 'pause-end-request'; rev: number; seq: number }
  | { t: 'pause-prepare'; rev: number; result: PauseTerminal }
  | { t: 'pause-accept'; rev: number }
  | { t: 'pause-commit'; result: PauseTerminal }
);

/** Everything two lockstep peers say to each other: plain, structured-cloneable objects. */
export type NetMsg =
  | PauseWire
  | { t: 'input'; tick: number; frame: InputFrame }
  /** At the end of `tick`: `sum` = `checksumMatch` then, `inputs` = hash of the frames run since the previous checkpoint. */
  | { t: 'checksum'; tick: number; sum: number; inputs: number }
  /** Host to guest, first message: everything the match is built from. */
  | { t: 'hello'; build: string; rules: RuleInputs; seed: number; ballStyle: number; cosmetics: Cosmetics }
  | { t: 'welcome'; cosmetics: Cosmetics }
  | { t: 'reject'; reason: RejectReason }
  | { t: 'ping'; n: number }
  | { t: 'pong'; n: number }
  /** Quick match, guest to host, after the handshake: the guest's player wants this match. The host starts once it wants it too. */
  | { t: 'accept' }
  /** Host to guest, last handshake message: the match begins, inputs are delayed by `delay` frames. */
  | { t: 'start'; delay: number }
  /** This side stops sampling; the other waits in the lockstep. The match phase is not touched (it is in the checksum). */
  | { t: 'pause'; reason: PauseReason }
  | { t: 'resume' }
  /**
   * This side gives up (or ran out of patience with a long pause): the match ends for both, without statistics.
   * `lapsed`: its reconnect window is already over, and the link is up again only for the rematch it asked for.
   */
  | { t: 'leave'; lapsed?: boolean }
  /**
   * First message on a new link after a loss: `next` = the next tick this side runs, `verified` = its `verifiedThrough`,
   * `pause` = whether it is paused (a `pause` or `resume` may have been lost). The other side then sends what is missing.
   */
  | { t: 'sync'; next: number; verified?: number; pause?: PauseReason | null };
