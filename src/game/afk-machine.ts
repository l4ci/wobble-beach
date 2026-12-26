import { PEER_CLOCK_SLACK_MS } from '../config/net';
import { AFK_WIRE_VERSION, type AfkEvidence, type AfkSettleWire, type AfkWire } from '../net/protocol';
import type { InputFrame, Side } from '../sim/types';
import {
  AFK_CUTOFF_MARGIN, AFK_EXPIRE_MS, AFK_MAX_STEP_MS, AFK_SETTLE_MS, adoptAfk, advanceAfk, afkCutoffLimit, afkResendDue, afkSide, createAfk,
  lapseIfPlayedOn, noteCross, noteProgress, observeActivity, playedOn, takeSnapshot, type AfkRun, type AfkSideView, type AfkState,
} from './online-afk';
import { admitsAfk, admitsCommit, decideAfk, type AfkOutcome, type TerminalFacts } from './online-terminal';

/**
 * The AFK settlement as a pure transition function, beside `pauseStep`: `afkStep(state, event, env)` returns the next
 * state and the effects to run, in order. It reads no clock, no runner and no channel; all of that arrives in the event.
 * Host proposes a cutoff (`afk-prepare`), both hold the runner there and read the score, the guest answers with its
 * reading (`afk-evidence`), the host commits when they agree (`afk-commit`) or cancels (`afk-cancel`).
 */
export interface AfkProtocol {
  /** Inactivity clock per side `[host, guest]`: the host measures it, the guest adopts the host's snapshots. */
  clock: AfkState;
  /** Guest only: the guest's own clock. Host snapshots (`adoptAfk`) never touch it. */
  own: AfkState;
  /** The open settlement: proposed, not yet committed or dropped. */
  run: AfkRun | null;
  /** Host: the last proposal's epoch. */
  epoch: number;
  /** Guest: the tick its own clock ran out and when it was last reported; resent until the host proposes. */
  cross: { tick: number; at: number } | null;
}

/** What the screen shows of the clock, per side `[host, guest]`. */
export const afkView = (p: AfkProtocol): [AfkSideView, AfkSideView] => [afkSide(p.clock, 0), afkSide(p.clock, 1)];

export const createAfkProtocol = (): AfkProtocol => ({ clock: createAfk(), own: createAfk(), run: null, epoch: 0, cross: null });

/** What the runner says on a tick; null before it exists. */
export interface AfkRunnerFacts { ticks: number; confirmed: number }

export type AfkEvent =
  /** One `checkDeadlines`: moves the clocks and drives the settlement. */
  | {
    t: 'tick'; now: number;
    /** `isLive(phase)`; `phase === 'playing'`; the pause control lets the match run (nobody paused or waiting). */
    live: boolean; playing: boolean; unpaused: boolean;
    /** The link is lost (reconnect window open): the proposal's time stands still. */
    offline: boolean;
    /** The sim is over (frozen ticks), and a natural result waits for its checkpoint. */
    matchOver: boolean; naturalPending: boolean;
    runner: AfkRunnerFacts | null;
    /** The score as this side reads it now; called only at the cutoff. */
    evidence: () => AfkEvidence;
  }
  /** A confirmed (actual) frame pair from the runner. */
  | { t: 'inputs'; tick: number; pair: readonly [InputFrame, InputFrame] }
  /** An AFK message of this match from the peer; `maxPrediction` is the runner's limit, for the cutoff check. */
  | { t: 'wire'; msg: AfkWire | AfkSettleWire; now: number; live: boolean; runner: (AfkRunnerFacts & { maxPrediction: number }) | null }
  /** Another ending (pause result, desync, leave) closed the match: the open run goes, nothing is sent. */
  | { t: 'abort' };

export interface AfkEnv { side: Side; match: number; delay: number; terminal: TerminalFacts }

export type AfkEffect =
  | { k: 'send'; msg: AfkWire | AfkSettleWire }
  | { k: 'begin'; epoch: number }
  | { k: 'cancel' }
  | { k: 'commit'; epoch: number; outcome: AfkOutcome }
  | { k: 'desync'; tick: number }
  /** What the screen shows of the clock now, per side. */
  | { k: 'view'; afk: [AfkSideView, AfkSideView] };

/** The runner stands at the agreed cutoff: the score is read there, no tick runs past it. */
export const afkHolds = (p: AfkProtocol, confirmed: number | null): boolean => !!p.run && confirmed !== null && confirmed >= p.run.cutoff;

const sameEvidence = (a: AfkEvidence, b: AfkEvidence): boolean => JSON.stringify(a) === JSON.stringify(b);

interface Cx { s: AfkProtocol; fx: AfkEffect[]; env: AfkEnv; term: { -readonly [K in keyof TerminalFacts]: TerminalFacts[K] } }

/** A new state whose own fields may be written; pairs and evidence below them are shared and only ever replaced. A deep copy cost 2 to 3.5 ms/s in a match (#2896). */
const copy = (p: AfkProtocol): AfkProtocol => ({ ...p, clock: { ...p.clock }, own: { ...p.own }, run: p.run && { ...p.run }, cross: p.cross && { ...p.cross } });

export function afkStep(state: AfkProtocol, event: AfkEvent, env: AfkEnv): { state: AfkProtocol; effects: AfkEffect[] } {
  const s = copy(state);
  const c: Cx = { s, fx: [], env, term: { ...env.terminal } };
  switch (event.t) {
    case 'tick': tick(c, event); break;
    case 'inputs': {
      // Only the host measures; both sides' confirmed frames are identical, so the guest's would add nothing. The guest keeps its own clock, never the host's word.
      const afk = env.side === 0 ? s.clock : s.own;
      observeActivity(afk, 0, event.tick, event.pair[0]); observeActivity(afk, 1, event.tick, event.pair[1]);
      break;
    }
    case 'wire': wire(c, event); break;
    case 'abort': s.run = null; break;
  }
  return { state: s, effects: c.fx };
}

const send = (c: Cx, msg: AfkWire | AfkSettleWire): void => { c.fx.push({ k: 'send', msg }); };
const begin = (c: Cx, epoch: number): boolean => {
  if (!admitsAfk(c.term, epoch)) return false;
  c.term.newest = epoch; c.term.pending = epoch;
  c.fx.push({ k: 'begin', epoch });
  return true;
};
const commit = (c: Cx, epoch: number, outcome: AfkOutcome): boolean => {
  if (!admitsCommit(c.term, epoch)) return false;
  c.term.pending = null; c.term.closed = true; c.term.outcome = outcome;
  c.fx.push({ k: 'commit', epoch, outcome });
  return true;
};
/** Drops the open run; the host tells the guest. */
const drop = (c: Cx, tell: boolean): void => {
  const { s, env } = c;
  if (!s.run) return;
  if (tell && env.side === 0) send(c, { t: 'afk-cancel', match: env.match, epoch: s.run.epoch });
  c.term.pending = null; c.fx.push({ k: 'cancel' });
  s.run = null;
};
const view = (c: Cx): void => { c.fx.push({ k: 'view', afk: afkView(c.s) }); };
const prepare = (c: Cx, run: AfkRun): void => {
  send(c, { t: 'afk-prepare', match: c.env.match, epoch: run.epoch, cutoff: run.cutoff, deadlines: run.deadlines });
};

/** Moves the inactivity clock; only a running, unpaused, connected match counts. The host tells the guest what it measured. */
function tick(c: Cx, e: Extract<AfkEvent, { t: 'tick' }>): void {
  const { s, env } = c, { now, runner: r } = e, st = s.clock;
  const held = afkHolds(s, r?.confirmed ?? null);
  // A gap this long is a hidden tab or a stalled frame loop: no input could have been seen, so it is not inactivity.
  const gap = st.lastNow === null ? 0 : now - st.lastNow;
  // The clock runs only while the match really plays: an agreed pause by either side, a menu or focus loss, and a lost
  // link all hold it. A visible warning survives that and resumes from the elapsed time it had.
  const live = e.playing && e.unpaused;
  const flowing = live && !held;
  // Input that stops arriving on an open link proves nothing about the player either: only actual confirmation counts.
  const stalled = !!r && noteProgress(st, r.confirmed, now, flowing && !e.matchOver);
  const counts = live && !e.matchOver && !held && gap <= AFK_MAX_STEP_MS && !stalled;
  advanceAfk(st, now, counts);
  if (env.side === 1) {
    advanceAfk(s.own, now, counts);
    // Latch the crossing tick like the host does, so activity before it cancels the expiry and a later one cannot revive it.
    if (r) for (const i of [0, 1] as const) if (s.own.elapsed[i] >= AFK_EXPIRE_MS) noteCross(s.own, i, r.ticks);
    // A side that played on after that crossing no longer supports a claim, and its next idle span counts from zero.
    for (const i of [0, 1] as const) lapseIfPlayedOn(s.own, i);
  }
  view(c);
  if (env.side === 0) {
    const snap = takeSnapshot(st, now);
    if (snap) send(c, { t: 'afk-state', v: AFK_WIRE_VERSION, match: env.match, serial: snap.serial, elapsed: snap.elapsed });
    if (st.elapsed[0] >= AFK_EXPIRE_MS && st.cross[0] === null && r) noteCross(st, 0, r.ticks);
  } else if (st.elapsed[1] < AFK_EXPIRE_MS) s.cross = null;
  else if (r && !s.run && !c.term.closed) {
    // Only the idle side numbers its own inputs, so it says at which tick its clock ran out; resent until the host proposes.
    s.cross ??= { tick: r.ticks, at: -Infinity };
    if (now - s.cross.at >= 500) { s.cross.at = now; send(c, { t: 'afk-cross', match: env.match, tick: s.cross.tick }); }
  }
  settle(c, e);
}

/**
 * Host: once every expired side's crossing is known and all earlier input is confirmed, propose a cutoff beyond both
 * frontiers. Both hold the runner there, read the real score, and the host commits when the readings are equal.
 */
function settle(c: Cx, e: Extract<AfkEvent, { t: 'tick' }>): void {
  const { s, env } = c, { now, runner: r } = e, st = s.clock, run = s.run;
  if (!r || !e.live) return;
  if (e.offline) { if (run) { run.at = now; run.sentAt = now; } return; }   // offline time is not the proposal's
  if (run) {
    if (e.naturalPending || c.term.pending !== run.epoch) { drop(c, true); return; }   // a natural result reached by the cutoff comes first
    if (env.side === 0 && now - run.at > AFK_SETTLE_MS) {
      // The guest refuses a side that played on after its crossing: that crossing lapses here too, else it is proposed forever.
      drop(c, true);
      for (const i of [0, 1] as const) if (run.deadlines[i] !== null) lapseIfPlayedOn(st, i);
      return;
    }
    if (r.confirmed < run.cutoff) { if (env.side === 0 && afkResendDue(run, now)) { run.sentAt = now; prepare(c, run); } return; }
    run.mine ??= e.evidence();
    if (env.side === 0) {
      if (run.theirs && !sameEvidence(run.theirs, run.mine)) { drop(c, true); c.fx.push({ k: 'desync', tick: run.cutoff }); return; }
      if (run.theirs) {
        const outcome = decideAfk(`${env.match}:${run.epoch}`, run.mine, run.deadlines);
        if (commit(c, run.epoch, outcome)) send(c, { t: 'afk-commit', match: env.match, epoch: run.epoch, evidence: run.mine });
      } else if (afkResendDue(run, now)) { run.sentAt = now; prepare(c, run); }
    } else if (afkResendDue(run, now)) { run.sentAt = now; send(c, { t: 'afk-evidence', match: env.match, epoch: run.epoch, evidence: run.mine }); }
    return;
  }
  if (env.side !== 0 || c.term.closed || e.naturalPending || !e.playing) return;
  const out = ([0, 1] as const).filter(i => st.elapsed[i] >= AFK_EXPIRE_MS);
  if (!out.length || !out.every(i => st.cross[i] !== null)) return;
  if (r.confirmed < Math.max(...out.map(i => st.cross[i]!))) return;   // earlier input still on its way: it may yet cancel
  const epoch = ++s.epoch;
  if (!begin(c, epoch)) return;
  const deadlines: [number | null, number | null] = [out.includes(0) ? st.deadline[0] : null, out.includes(1) ? st.deadline[1] : null];
  s.run = { epoch, cutoff: r.ticks + env.delay + AFK_CUTOFF_MARGIN, deadlines, at: now, sentAt: now, mine: null, theirs: null };
  prepare(c, s.run);
}

/**
 * Every side a settlement names as expired must have run out on the guest's own clock too, and it must name one. A latched
 * expiry counts only while that side showed no intentional confirmed activity since its own crossing: later play revokes it.
 * Before the guest's own crossing, an idle span within the peers' clock slack of the limit is enough.
 */
export function ownIdleSupports(own: AfkState, deadlines: readonly [number | null, number | null]): boolean {
  if (deadlines[0] === null && deadlines[1] === null) return false;
  return ([0, 1] as const).every(i => {
    if (deadlines[i] === null) return true;
    if (own.cross[i] !== null) return !playedOn(own, i);
    return own.elapsed[i] + PEER_CLOCK_SLACK_MS >= AFK_EXPIRE_MS && own.late[i] === null;
  });
}

function wire(c: Cx, e: Extract<AfkEvent, { t: 'wire' }>): void {
  const { s, env } = c, { msg, runner: r } = e;
  if (msg.match !== env.match) return;   // another match's message is no news
  const run = s.run;
  switch (msg.t) {
    case 'afk-state':
      // The host measures, the guest adopts.
      if (env.side === 1 && adoptAfk(s.clock, msg, e.now)) view(c);
      break;
    case 'afk-cross':
      if (env.side === 0) noteCross(s.clock, 1, msg.tick);
      break;
    case 'afk-prepare':
      if (env.side !== 1 || !r || !e.live || run?.epoch === msg.epoch || r.confirmed > msg.cutoff || msg.cutoff > afkCutoffLimit(r.ticks, env.delay, r.maxPrediction) || !ownIdleSupports(s.own, msg.deadlines) || !begin(c, msg.epoch)) break;
      s.run = { epoch: msg.epoch, cutoff: msg.cutoff, deadlines: msg.deadlines, at: e.now, sentAt: -Infinity, mine: null, theirs: null };
      break;
    case 'afk-evidence':
      if (env.side !== 0 || run?.epoch !== msg.epoch) break;
      if (c.term.outcome) send(c, { t: 'afk-commit', match: env.match, epoch: msg.epoch, evidence: run.mine! });   // the commit was lost: replay it
      else run.theirs = msg.evidence;
      break;
    case 'afk-commit': {
      if (env.side !== 1 || run?.epoch !== msg.epoch || !run.mine || c.term.closed) break;
      if (!sameEvidence(msg.evidence, run.mine)) { drop(c, false); c.fx.push({ k: 'desync', tick: run.cutoff }); break; }
      commit(c, msg.epoch, decideAfk(`${env.match}:${msg.epoch}`, run.mine, run.deadlines));
      break;
    }
    case 'afk-cancel':
      if (env.side === 1 && run?.epoch === msg.epoch && !c.term.closed) drop(c, false);
      break;
  }
}
