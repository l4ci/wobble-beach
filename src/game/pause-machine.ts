import { PAUSE_ABANDON_MS, PAUSE_BUDGET_MS, PEER_CLOCK_SLACK_MS, SCORELESS_ABANDON_MS } from '../config/net';
import type { PauseReason, PauseSnapshot, PauseTerminal, PauseWire } from '../net/protocol';
import type { Side } from '../sim/types';
import { countdownLeft, startCount, stopCount, type Counting } from './resume-countdown';

/** Clear order of pause messages: how far past the last one taken in order an intent may be and still wait for its turn. The guest repeats the others. */
export const PAUSE_SEQ_WINDOW = 64;

/**
 * The pause protocol as a pure transition function: `pauseStep(state, event, env)` returns the next state and the
 * effects to run, in order. It reads no clock and calls nothing; the time and the point flag arrive in `env`.
 * seq orders each player's intents, rev identifies the host's joint decision epoch, and serial orders time
 * snapshots within that epoch. Old snapshots must never restart a clock.
 */
type Accounts = PauseSnapshot['accounts'];
type Intent = Extract<PauseWire, { t: 'pause-intent' }>;

export interface PauseState {
  readonly side: Side; readonly match: number;
  rev: number; agreed: number; seq: number; remoteSeq: number; point: boolean; serial: number; heardSerial: number;
  desired: PauseReason | null;
  recoveryIntent: { seq: number; reason: PauseReason | null } | null;
  terminal: PauseTerminal | null; pending: PauseTerminal | null; accepted: PauseTerminal | null;
  connected: boolean; restoring: boolean; resumePending: boolean;
  /** The guest's own pause time, measured on its own clock: a host snapshot never overwrites it.
   * `point` may come from the host (its sim runs ahead of a paused guest); a forfeit against the guest needs `ownPoint`. */
  ownPoint: boolean; ownUsed: number; ownSince: number | null;
  snapshotAt: number;
  /** The countdown after a pause (#2966): whose Resume started it, and since when. Both sides start it from the same `pause-state`. */
  counting: Counting | null;
  /** The guest just relinked: a pause that ended without a link starts no countdown. */
  rejoined: boolean;
  accounts: Accounts;
  waiting: Map<number, Intent>;
  unconfirmed: Map<number, Intent>;
}

export type PauseEvent =
  | { type: 'change'; reason: PauseReason | null }
  | { type: 'receive'; msg: PauseWire }
  | { type: 'tick' } | { type: 'requestEnd' } | { type: 'disconnect' } | { type: 'reconnect' };

/** What the machine may not know on its own: the clock and whether the local sim has a point. */
export interface PauseEnv { now: number; hasPoint: boolean;
  /** A resume now starts the countdown. */
  counts?: boolean }

export type PauseEffect =
  | { k: 'send'; msg: PauseWire }
  | { k: 'changed'; reasons: [PauseReason | null, PauseReason | null] }
  | { k: 'ended'; result: PauseTerminal }
  | { k: 'reconnected' };

export function initPause(side: Side, match: number, now: number): PauseState {
  return {
    side, match, rev: 0, agreed: -1, seq: 0, remoteSeq: 0, point: false, serial: 0, heardSerial: -1,
    desired: null, recoveryIntent: null, terminal: null, pending: null, accepted: null,
    connected: true, restoring: false, resumePending: false,
    ownPoint: false, ownUsed: 0, ownSince: null, snapshotAt: now, counting: null, rejoined: false,
    accounts: [{ reason: null, used: 0, elapsed: 0, held: 0, seq: 0 }, { reason: null, used: 0, elapsed: 0, held: 0, seq: 0 }],
    waiting: new Map(), unconfirmed: new Map(),
  };
}

/** Changes the state a match begins with: a page that takes a match up again knows the time each side has used. */
export type PauseStart = (fresh: PauseState) => void;

const bothPaused = (s: PauseState): boolean => s.accounts.every(a => a.reason);
/** The accounts as of `now`: paused time accrues while the link is up; time both sides are paused is also counted as held. */
export function currentAccounts(s: PauseState, now: number): Accounts {
  const dt = Math.max(0, now - s.snapshotAt), hold = bothPaused(s);
  return s.accounts.map(a => ({ ...a,
    elapsed: a.elapsed + (s.connected && a.reason ? dt : 0),
    held: a.held + (s.connected && hold ? dt : 0),
  })) as Accounts;
}
/** Time on the auto-end clock: the pause so far minus the stretches both sides were paused. */
const running = (a: Accounts[number]): number => a.elapsed - a.held;
const ownPaused = (s: PauseState, now: number): number => s.ownUsed + (s.ownSince !== null ? Math.max(0, now - s.ownSince) : 0);
const eligibleAt = (s: PauseState, now: number, side: Side): boolean => {
  const a = currentAccounts(s, now), other = a[1 - side]!;
  return s.point && !a[side].reason && !!other.reason && other.used + other.elapsed >= PAUSE_BUDGET_MS;
};
const automaticAt = (s: PauseState, now: number): PauseTerminal | null => {
  const a = currentAccounts(s, now), limit = s.point ? PAUSE_ABANDON_MS : SCORELESS_ABANDON_MS;
  if (a.every(p => p.reason)) return null;   // both paused: nobody waits, the clock holds
  const due = a.map(p => !!p.reason && running(p) >= limit);
  if (!due.some(Boolean)) return null;
  if (!s.point) return { id: s.rev, winner: null, reason: 'scoreless' };
  const loser = due[0] ? 0 : 1;
  return { id: s.rev, winner: loser === 0 ? 1 : 0, reason: 'forfeit' };
};

/** Read-side figures for the UI and the online match, all derived from the state. */
export const pauseView = {
  canEnd: (s: PauseState, now: number): boolean => s.connected && !s.terminal && !s.pending && s.desired === null && eligibleAt(s, now, s.side),
  playing: (s: PauseState): boolean => s.connected && !s.pending && !s.counting && s.desired === null && s.accounts.every(a => !a.reason) && (s.side === 0 ? !s.resumePending : s.accounts[1].seq === s.seq),
  confirmedScoreless: (s: PauseState): boolean => s.connected && !s.point && s.accounts.some(a => a.reason) && (s.side === 0 ? s.agreed === s.rev : s.accounts[1].seq === s.seq),
  left: (s: PauseState, now: number): number => {
    const ages = currentAccounts(s, now).filter(a => a.reason).map(running);
    return Math.max(0, Math.ceil(((s.point ? PAUSE_ABANDON_MS : SCORELESS_ABANDON_MS) - Math.max(0, ...ages)) / 1000));
  },
  accounts: (s: PauseState, now: number): Accounts => currentAccounts(s, now),
  held: (s: PauseState): boolean => s.connected && !s.terminal && bothPaused(s),
  resumeLeft: countdownLeft,
  locked: (s: PauseState): boolean => s.pending !== null || s.terminal !== null,
};

interface Cx { s: PauseState; fx: PauseEffect[]; env: PauseEnv }

export function pauseStep(state: PauseState, event: PauseEvent, env: PauseEnv): { state: PauseState; effects: PauseEffect[] } {
  const s: PauseState = { ...state, accounts: state.accounts.map(a => ({ ...a })) as Accounts, waiting: new Map(state.waiting), unconfirmed: new Map(state.unconfirmed) };
  const c: Cx = { s, fx: [], env };
  switch (event.type) {
    case 'change': change(c, event.reason); break;
    case 'requestEnd': requestEnd(c); break;
    case 'tick': tick(c); break;
    case 'disconnect': disconnect(c); break;
    case 'reconnect': reconnect(c); break;
    case 'receive': receive(c, event.msg); break;
  }
  return { state: s, effects: c.fx };
}

const send = (c: Cx, msg: PauseWire): void => { c.fx.push({ k: 'send', msg }); };
const ownStop = (c: Cx): void => { c.s.ownUsed = ownPaused(c.s, c.env.now); c.s.ownSince = null; };
const advertise = (c: Cx): void => {
  const { s } = c;
  if (s.side === 1 && s.connected && !s.terminal) for (const intent of s.unconfirmed.values()) send(c, intent);
};
const remember = (c: Cx): void => { c.s.accounts = currentAccounts(c.s, c.env.now); c.s.snapshotAt = c.env.now; };
const snapshot = (c: Cx): void => {
  const { s } = c;
  send(c, { t: 'pause-state', match: s.match, serial: ++s.serial, rev: s.rev, accounts: currentAccounts(s, c.env.now), point: s.point });
};
const sync = (c: Cx, reply = false): void => {
  const { s } = c;
  // Only the opening checkpoint may skip offline versions. Later changes travel as
  // ordered intents, even if a sync retry/reply overtakes the original checkpoint.
  const intent = s.recoveryIntent ?? { seq: s.seq, reason: s.desired };
  send(c, { t: 'pause-sync', match: s.match, ...intent, point: s.point || c.env.hasPoint, serial: s.serial, reply, result: s.terminal });
};
const notify = (c: Cx): void => { c.fx.push({ k: 'changed', reasons: c.s.accounts.map(a => a.reason) as [PauseReason | null, PauseReason | null] }); };
const observePoint = (c: Cx): void => {
  const { s } = c;
  if (c.env.hasPoint) s.ownPoint = true;
  if (s.point || !c.env.hasPoint) return;
  s.point = true;
  if (s.side === 0) { s.rev++; s.agreed = -1; s.pending = null; snapshot(c); } else send(c, { t: 'pause-point', match: s.match });
};
const eligible = (c: Cx, side: Side): boolean => eligibleAt(c.s, c.env.now, side);
const automatic = (c: Cx): PauseTerminal | null => automaticAt(c.s, c.env.now);
const propose = (c: Cx, requester: Side): void => {
  const { s } = c;
  if (s.terminal || s.pending || s.agreed !== s.rev || !eligible(c, requester)) return;
  s.pending = automatic(c) ?? { id: s.rev, winner: requester, reason: 'forfeit' };
  snapshot(c);
  send(c, { t: 'pause-prepare', match: s.match, rev: s.rev, result: s.pending });
};
const proposeAutomatic = (c: Cx): void => {
  const { s } = c;
  if (s.terminal || s.pending || s.agreed !== s.rev) return;
  s.pending = automatic(c);
  if (s.pending) { snapshot(c); send(c, { t: 'pause-prepare', match: s.match, rev: s.rev, result: s.pending }); }
};
const finish = (c: Cx, result: PauseTerminal): void => {
  if (c.s.terminal) return;
  c.s.terminal = result; c.s.pending = null; c.fx.push({ k: 'ended', result });
};
const apply = (c: Cx, side: Side, reason: PauseReason | null, version: number): void => {
  const { s } = c;
  stopCount(s, c.env.now, side); remember(c);
  const a = s.accounts[side];
  if (a.reason !== reason) {
    if (a.reason) a.used += a.elapsed;
    a.elapsed = 0; a.held = 0; a.reason = reason;
    if (!reason) startCount(s, side, c.env);
  }
  a.seq = version; s.resumePending = s.accounts.every(p => !p.reason); s.rev++; s.pending = null; s.agreed = -1;
  notify(c); snapshot(c);
};
/** A forfeit against this guest needs its own proof: its pause intent and its own measured pause time. */
const supported = (c: Cx, r: PauseTerminal, auto: boolean): boolean => {
  const { s } = c;
  if (r.reason !== 'forfeit' || r.winner === s.side) return true;
  // Known limit: a guest that paused before its own sim reached the host's point has no `ownPoint`, so an honest forfeit
  // is refused and the pause stays open until the guest resumes. A guest cannot tell that from a forged claim.
  if (!s.ownPoint || s.desired === null || s.ownSince === null) return false;
  // The automatic end counts one continuous pause; the requested end counts every pause of the match.
  return auto ? c.env.now - s.ownSince + PEER_CLOCK_SLACK_MS >= PAUSE_ABANDON_MS : ownPaused(s, c.env.now) + PEER_CLOCK_SLACK_MS >= PAUSE_BUDGET_MS;
};

function disconnect(c: Cx): void {
  const { s } = c;
  if (!s.connected) { s.restoring = false; return; }
  stopCount(s, c.env.now); ownStop(c); remember(c); s.connected = false; s.restoring = false; s.pending = null; s.agreed = -1;
  for (const a of s.accounts) { a.used += a.elapsed; a.elapsed = 0; a.held = 0; }
}
function reconnect(c: Cx): void {
  const { s } = c;
  s.recoveryIntent = { seq: s.seq, reason: s.desired };
  if (s.desired !== null && s.ownSince === null) s.ownSince = c.env.now;
  s.unconfirmed.clear();
  s.restoring = true;
  sync(c);
}
function change(c: Cx, reason: PauseReason | null): void {
  const { s } = c;
  if (s.terminal || s.pending || s.desired === reason) return;
  stopCount(s, c.env.now); observePoint(c); s.desired = reason; s.seq++;
  if (reason === null) ownStop(c); else if (s.ownSince === null && s.connected) s.ownSince = c.env.now;
  if (s.side === 1) s.unconfirmed.set(s.seq, { t: 'pause-intent', match: s.match, seq: s.seq, reason, point: s.point });
  if (!s.connected) return;
  if (s.side === 0) apply(c, 0, reason, s.seq);
  else advertise(c);
}
function requestEnd(c: Cx): void {
  const { s } = c;
  observePoint(c);
  if (!s.connected || s.terminal || s.pending || s.desired !== null || !eligible(c, s.side)) return;
  if (s.side === 0) propose(c, 0);
  else send(c, { t: 'pause-end-request', match: s.match, rev: s.rev, seq: s.seq });
}
function tick(c: Cx): void {
  const { s } = c;
  if (!countdownLeft(s, c.env.now)) stopCount(s, c.env.now);
  observePoint(c);
  if (s.restoring) sync(c);
  advertise(c);
  if (s.side === 1 && s.connected && !s.terminal && !s.pending && automatic(c)) send(c, { t: 'pause-expire', match: s.match, rev: s.rev, seq: s.seq });
  if (s.side === 0 && s.connected && !s.terminal) {
    if (s.agreed !== s.rev) snapshot(c);
    else proposeAutomatic(c);
    if (s.pending) send(c, { t: 'pause-prepare', match: s.match, rev: s.rev, result: s.pending });
  }
}
function receive(c: Cx, msg: PauseWire): void {
  const { s } = c;
  if (msg.match !== s.match || (s.terminal && msg.t !== 'pause-sync') || (!s.connected && !(s.restoring && msg.t === 'pause-sync'))) return;
  observePoint(c);
  switch (msg.t) {
    case 'pause-sync':
      if (s.terminal) {
        if (s.restoring) { s.restoring = false; s.connected = true; c.fx.push({ k: 'reconnected' }); }
        if (!msg.reply) sync(c, true);
        break;
      }
      // A lost commit is replayed only to a peer that accepted precisely this outcome.
      // An unrelated/stale terminal can never award a new result or restart the match.
      if (msg.result && s.accepted && msg.result.id === s.accepted.id && msg.result.winner === s.accepted.winner && msg.result.reason === s.accepted.reason) {
        s.restoring = false; s.connected = true; c.fx.push({ k: 'reconnected' }); finish(c, s.accepted); break;
      }
      if (!s.restoring) { if (s.connected && !msg.reply) { sync(c, true); if (s.side === 0) snapshot(c); } break; }
      s.connected = true; s.snapshotAt = c.env.now; s.point ||= msg.point;
      if (s.side === 0) {
        s.waiting.clear(); s.remoteSeq = msg.seq;
        s.accounts[0].reason = s.desired; s.accounts[0].seq = s.seq;
        apply(c, 1, msg.reason, msg.seq);   // still restoring: a pause that ended without a link starts no countdown
      } else { s.rejoined = true; s.heardSerial = Math.max(s.heardSerial, msg.serial); }
      s.restoring = false;
      c.fx.push({ k: 'reconnected' });
      // The host may still be restoring and drop this advertisement. Keep every
      // transition until an authoritative state confirms its sequence.
      advertise(c);
      if (!msg.reply) sync(c, true);
      break;
    case 'pause-point':
      if (s.side === 0 && !s.point) { s.point = true; s.rev++; s.agreed = -1; s.pending = null; snapshot(c); }
      break;
    case 'pause-intent':
      if (s.side !== 0 || msg.seq <= s.remoteSeq || msg.seq > s.remoteSeq + PAUSE_SEQ_WINDOW) break;
      // A later pause may follow a resume that ends the previous continuous pause.
      // Only pause-sync above reconciles offline gaps; live transitions stay contiguous.
      s.waiting.set(msg.seq, msg);
      for (let next = s.waiting.get(s.remoteSeq + 1); next; next = s.waiting.get(s.remoteSeq + 1)) {
        s.waiting.delete(next.seq); s.remoteSeq = next.seq;
        s.point ||= next.point;
        apply(c, 1, next.reason, next.seq);
      }
      break;
    case 'pause-state': {
      if (s.side !== 1 || msg.rev < s.rev || msg.serial <= s.heardSerial) break;
      s.heardSerial = msg.serial;
      if (msg.rev !== s.rev) { s.pending = null; s.accepted = null; }
      const resumed = s.accounts.findIndex(a => a.reason);   // who still paused before this state
      if (msg.accounts.some(a => a.reason)) stopCount(s, c.env.now);
      s.rev = msg.rev; s.accounts = structuredClone(msg.accounts); s.snapshotAt = c.env.now; s.point ||= msg.point;
      for (const version of s.unconfirmed.keys()) if (version <= s.accounts[1].seq) s.unconfirmed.delete(version);
      if (resumed >= 0 && !s.rejoined) startCount(s, resumed as Side, c.env);
      s.rejoined = false;
      notify(c);
      send(c, { t: 'pause-state-ack', match: s.match, rev: s.rev, seq: s.seq, point: s.point });
      advertise(c);
      break;
    }
    case 'pause-state-ack':
      if (s.side !== 0 || msg.rev !== s.rev || msg.seq !== s.accounts[1].seq) break;
      if (msg.point && !s.point) { s.point = true; s.rev++; s.agreed = -1; s.pending = null; snapshot(c); break; }
      // The guest started half a round trip after this side: with that much added both go on in the same moment.
      if (s.resumePending && s.counting) {
        const way = (c.env.now - s.counting.from) / 2;
        s.counting = { ...s.counting, from: s.counting.from + way, way };
      }
      s.agreed = s.rev; s.resumePending = false;
      break;
    case 'pause-expire':
      if (s.side === 0 && msg.rev === s.rev && msg.seq === s.accounts[1].seq) proposeAutomatic(c);
      break;
    case 'pause-end-request':
      if (s.side === 0 && msg.rev === s.rev && msg.seq === s.accounts[1].seq) propose(c, 1);
      break;
    case 'pause-prepare': {
      if (s.side !== 1 || msg.rev !== s.rev || s.accounts[1].seq !== s.seq || msg.result.id !== s.rev) break;
      const auto = automatic(c);
      const matchesAuto = auto && auto.reason === msg.result.reason && auto.winner === msg.result.winner;
      if (!matchesAuto && !(msg.result.reason === 'forfeit' && msg.result.winner !== null && eligible(c, msg.result.winner))) break;
      if (!supported(c, msg.result, !!matchesAuto)) break;
      if (s.pending && (s.pending.winner !== msg.result.winner || s.pending.reason !== msg.result.reason)) break;
      s.pending = msg.result; s.accepted = msg.result;
      send(c, { t: 'pause-accept', match: s.match, rev: s.rev });
      break;
    }
    case 'pause-accept': {
      if (s.side !== 0 || !s.pending || msg.rev !== s.rev) break;
      const result = s.pending;
      send(c, { t: 'pause-commit', match: s.match, result });
      if (s.connected) finish(c, result);
      break;
    }
    case 'pause-commit':
      if (s.side === 1 && s.pending && msg.result.id === s.pending.id && msg.result.winner === s.pending.winner && msg.result.reason === s.pending.reason) finish(c, s.pending);
      break;
  }
}
