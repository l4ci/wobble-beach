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

/** The real score both peers read at the agreed cutoff tick: sets won, points of the running set, points of each finished set. */
export interface AfkEvidence { sets: [number, number]; score: [number, number]; setScores: [number, number][] }
/** AFK settlement, control plane: the idle side reports its crossing tick, the host proposes a future cutoff, both read the score there, the host commits. */
export type AfkSettleWire = { match: number } & (
  | { t: 'afk-cross'; tick: number }
  | { t: 'afk-prepare'; epoch: number; cutoff: number; deadlines: [number | null, number | null] }
  | { t: 'afk-evidence'; epoch: number; evidence: AfkEvidence }
  | { t: 'afk-commit'; epoch: number; evidence: AfkEvidence }
  | { t: 'afk-cancel'; epoch: number }
);
const isCount = (n: unknown, max = 1_000_000): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
const pairOf = (v: unknown, ok: (n: unknown) => boolean): v is [unknown, unknown] => Array.isArray(v) && v.length === 2 && ok(v[0]) && ok(v[1]);
function parseEvidence(raw: unknown): AfkEvidence | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = raw as Record<string, unknown>;
  if (!pairOf(e.sets, n => isCount(n, 100)) || !pairOf(e.score, n => isCount(n, 1000))) return null;
  if (!Array.isArray(e.setScores) || e.setScores.length > 100 || !e.setScores.every(p => pairOf(p, n => isCount(n, 1000)))) return null;
  const sets = e.sets as [number, number], score = e.score as [number, number];
  return { sets: [sets[0], sets[1]], score: [score[0], score[1]], setScores: (e.setScores as [number, number][]).map(p => [p[0], p[1]]) };
}
/** Shape-checks an untrusted settlement message; null = not one. The match binding is the caller's to compare. */
export function parseAfkSettle(raw: unknown): AfkSettleWire | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  if (!isCount(m.match, Number.MAX_SAFE_INTEGER)) return null;
  const match = m.match;
  switch (m.t) {
    case 'afk-cross': return isCount(m.tick, Number.MAX_SAFE_INTEGER) ? { t: 'afk-cross', match, tick: m.tick } : null;
    case 'afk-cancel': return isCount(m.epoch, Number.MAX_SAFE_INTEGER) ? { t: 'afk-cancel', match, epoch: m.epoch } : null;
    case 'afk-prepare': {
      const ok = (n: unknown) => n === null || isCount(n, 3_600_000);
      if (!isCount(m.epoch, Number.MAX_SAFE_INTEGER) || !isCount(m.cutoff, Number.MAX_SAFE_INTEGER) || !pairOf(m.deadlines, ok)) return null;
      const d = m.deadlines as [number | null, number | null];
      return { t: 'afk-prepare', match, epoch: m.epoch, cutoff: m.cutoff, deadlines: [d[0], d[1]] };
    }
    case 'afk-evidence': case 'afk-commit': {
      const evidence = parseEvidence(m.evidence);
      return evidence && isCount(m.epoch, Number.MAX_SAFE_INTEGER) ? { t: m.t, match, epoch: m.epoch, evidence } : null;
    }
    default: return null;
  }
}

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
