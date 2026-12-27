import type { AppState } from '../../game/state';
import type { MatchTicket } from '@wobble/shared/protocol';
import { MATCH_CHECKPOINT_STRIDE } from '@wobble/shared/protocol';
import { departureCounts, isLive } from '../../game/online-match';
import { createHistoryReader } from '../../game/online-history';
import { dropOnlineReturn, readOnlineReturn, returnLeft, returnWaitMs, writeOnlineReturn, RETURN_NEWS_MS, type OnlineReturnRecord, type OnlineReturnRoom } from '../../game/online-return';
import { pauseMemory } from '../../game/online-resume';
import type { HandshakeResult } from '../../net/handshake';
import type { LockstepPast } from '../../net/lockstep';
import { createMatchChain, type MatchChain } from '../../net/match-chain';
import type { PeerLink } from '../../net/webrtc';
import { IDLE } from '../../sim/input-frame';
import { SIM_VERSION } from '../../sim/version';
import type { KeyValueStore } from '../../storage/kv-repository';
import type { OnlineReturnState } from '../../ui/contracts/open-match';
import { comeBackSearch, type ReturnSearch } from './come-back';
import type { ReturnKeys, ReturnLock } from './return-keys';

/** A match that begins or goes on, as the online service hands it over for the record. */
export interface ReturnMatch {
  side: 0 | 1;
  result: HandshakeResult;
  /** The seat token of this room; undefined on a server that gave none. */
  seat(): string | undefined;
  peer: string | null;
  challenge: boolean;
  weekendFactor: number;
  ticket: MatchTicket | null;
}
/** What the service needs to take a match up again. */
export interface ReturnOrder {
  side: 0 | 1;
  room: OnlineReturnRoom;
  leftMs: number;
  /** Time each side has been away until now, this absence included. */
  away: [number, number];
  /** Asks the other side for the inputs; rejects when the link ends, no answer comes, or they are not the ones of this match. */
  past(l: PeerLink): Promise<LockstepPast>;
}
export interface OnlineReturnsDeps {
  app: AppState;
  kv: KeyValueStore;
  keys: ReturnKeys;
  lock: ReturnLock;
  build(): string;
  /** Epoch milliseconds: a closed page has no other clock. */
  wallNow(): number;
  account(): string | null;
  certificate(): Promise<RTCCertificate | null>;
  /** The page goes on with the certificate of the closed one. */
  adopt(c: RTCCertificate): void;
  /** The win streak that the running match holds back; null while none. */
  heldStreak(): number | null;
  comeBack(run: ReturnSearch): Promise<boolean>;
  /** The page is about to go. */
  onHide(run: () => void): void;
  changed(): void;
}
export interface OnlineReturns {
  /** A match runs on this page: from now on the record follows it. */
  began(m: ReturnMatch): void;
  /** The player left the match or began something else online. */
  left(): void;
  view(): OnlineReturnState | null;
  go(): void;
  /** Gives the match up, or puts the notice of an ended one away. */
  dismiss(): void;
  /** Looks for a match of a closed page. */
  look(): Promise<void>;
}

const WRITE_MS = 2_000, POLL_MS = 500, ANSWER_MS = 8_000;
class OtherMatch extends Error { override name = 'OtherMatch'; }
const chainOf = (seed: number): MatchChain => createMatchChain(`return/${seed}`);

/** The inputs of `past` up to the stored checkpoint must be the ones this device has played and seen. */
async function verify({ frames: [host, guest] }: LockstepPast, room: OnlineReturnRoom): Promise<void> {
  if (!room.check) return;
  const { tick, digest } = room.check, chain = chainOf(room.result.seed);
  for (let t = 0; t < tick; t++) {   // an input runs `delay` ticks after it was made (`net/lockstep.ts`)
    const at = t - room.result.delay, pair = at < 0 ? [IDLE, IDLE] as const : [host[at], guest[at]] as const;
    if (!pair[0] || !pair[1]) throw new OtherMatch('the inputs are too short');
    chain.push([pair[0], pair[1]]);
  }
  if (await chain.link(tick / MATCH_CHECKPOINT_STRIDE) !== digest) throw new OtherMatch('the inputs are of another match');
}

function askPast(l: PeerLink, side: 0 | 1, room: OnlineReturnRoom): Promise<LockstepPast> {
  const { seed, delay, rules } = room.result, reader = createHistoryReader(seed, delay, { side, ticks: room.ticks }, rules.moves !== undefined);
  return new Promise<LockstepPast>((resolve, reject) => {
    const end = (run: () => void) => { clearTimeout(timer); off(); run(); };
    const timer = setTimeout(() => end(() => reject(new Error('no answer'))), ANSWER_MS);
    const off = l.channel.onMessage(m => {
      if (m.t !== 'history') return;
      try { const past = reader.take(m); if (past) end(() => resolve(past)); } catch (e) { end(() => reject(new OtherMatch(String(e)))); }
    });
    l.onClose(() => end(() => reject(new Error('closed'))));
    l.channel.send({ t: 'sync', match: seed, next: 0, remoteNext: 0, verified: -1 });
  }).then(async past => { await verify(past, room); return past; });
}

/**
 * The running online match of this device, kept so that a page that was closed or crashed can go on with it (#2964): the record
 * while a match runs, and the offer on the next page. Loaded with the match code, or at the start when a record is there.
 */
export function createOnlineReturns(d: OnlineReturnsDeps): OnlineReturns {
  const S = d.app.session, o = S.online;
  let release: (() => void) | null = null;
  /** The match that is recorded now. */
  let run: { m: ReturnMatch; chain: MatchChain; pushed: number; check: OnlineReturnRoom['check']; timer: ReturnType<typeof setInterval>; wroteAt: number } | null = null;
  /** Orders the starts: a lock or a store that answers late belongs to a match that is over. */
  let turn = 0;
  let offer: OnlineReturnRecord | null = null, going = false, poll: ReturnType<typeof setInterval> | undefined;

  const clear = (): void => { dropOnlineReturn(d.kv); d.keys.drop(); };
  /** The stored match is not wanted any more, unless another page plays it. */
  const forget = (): void => {
    turn++; unpoll();
    if (offer) { offer = null; clear(); d.changed(); } else void d.lock.free().then(free => { if (free && !run) clear(); });
  };
  const unlock = (): void => { release?.(); release = null; };
  function record(): OnlineReturnRecord | null {
    if (!run) return null;
    const { m } = run, seat = m.seat(), c = o.conn, pause = o.control && pauseMemory(o.control);
    if (!seat || !m.peer || !pause) return null;
    return {
      build: d.build(), sim: SIM_VERSION, at: d.wallNow(), profileId: S.profile?.id ?? null, account: d.account(), side: m.side, opponent: o.cosmetics[1 - m.side]!.name,
      score: [...S.match.score], sets: [...S.match.sets], counts: departureCounts(o, S.match, 'silent'),
      room: {
        code: c.code, seat, peer: m.peer, quick: c.quick, privateRoom: !!c.privateRoom, ranked: c.policy.rated, rankedMode: c.rankedMode, challenge: m.challenge, result: m.result,
        weekendFactor: m.weekendFactor, ticket: m.ticket, streak: d.heldStreak(), waitMs: returnWaitMs(!!o.control?.confirmedScoreless, c.policy.scorelessDepartureCounts),
        away: [...o.away], ticks: o.runner?.ticks ?? 0, pause, check: run.check,
      },
    };
  }
  const running = (): boolean => !!run && isLive(o.phase) && o.seed === run.m.result.seed;
  /** Adds what both sides have checked since the last time: later inputs of this page may never have reached the other side. */
  function digest(): void {
    if (!run || !o.lockstep || !o.runner) return;
    const mine = run, to = Math.floor(Math.min(o.runner.stepped, o.lockstep.verifiedThrough + 1) / MATCH_CHECKPOINT_STRIDE) * MATCH_CHECKPOINT_STRIDE;
    if (to <= mine.pushed) return;
    for (const frames of o.lockstep.framesBetween(mine.pushed, to)) mine.chain.push(frames);
    mine.pushed = to;
    void mine.chain.link(to / MATCH_CHECKPOINT_STRIDE).then(link => { if (to >= (mine.check?.tick ?? 0)) mine.check = { tick: to, digest: link }; }, () => {});
  }
  function write(): void {
    if (!running()) { stop(); return; }
    run!.wroteAt = d.wallNow();
    const r = record();
    if (!r || !writeOnlineReturn(d.kv, r)) dropOnlineReturn(d.kv);   // an old state would promise time that is gone
  }
  /** The match is over, or never could be recorded. */
  function stop(): void {
    turn++;
    if (!run) return;
    clearInterval(run.timer); run = null;
    clear(); unlock();
  }
  d.onHide(() => { if (run) write(); });

  /** No way back any more. How the match ended is not known here: the other player may have left as well, or first. */
  function settle(r: OnlineReturnRecord): void {
    d.keys.drop();
    offer = { ...r, room: null };
    if (!writeOnlineReturn(d.kv, offer)) dropOnlineReturn(d.kv);
  }
  function unpoll(): void { clearInterval(poll); poll = undefined; }
  /** One look at the record; false when there is nothing (more) to offer. */
  async function check(): Promise<boolean> {
    if (run || going) return true;
    const mine = turn, free = await d.lock.free();
    if (run || going || mine !== turn) return true;
    if (!free) { offer = null; return true; }   // another page plays it
    const r = readOnlineReturn(d.kv);
    if (!r || d.wallNow() - r.at >= RETURN_NEWS_MS) { offer = null; clear(); return false; }
    offer = r;
    if (r.room && (returnLeft(r, r.room, d.wallNow()) === 0 || r.build !== d.build() || r.sim !== SIM_VERSION)) settle(r);
    return offer.room !== null;
  }
  async function step(): Promise<void> { if (!await check()) unpoll(); d.changed(); }

  async function go(): Promise<void> {
    const r = offer, room = r?.room;
    if (!r || !room || going) return;
    going = true; d.changed();
    const mine = turn;
    const [cert, lock] = await Promise.all([d.keys.get(), d.lock.take()]);
    if (mine !== turn) { lock?.(); going = false; return; }   // the player went on to something else
    if (!lock) { going = false; offer = null; d.changed(); return; }   // another page was faster
    release = lock;
    const now = d.wallNow(), leftMs = returnLeft(r, room, now), away: [number, number] = [...room.away];
    away[r.side] += Math.max(0, now - r.at);
    let back = false;
    if (cert && leftMs > 0) {
      d.adopt(cert);
      back = await d.comeBack(comeBackSearch(d.app, { side: r.side, room, leftMs, away, past: l => askPast(l, r.side, room) })).catch(() => false);
    }
    going = false;
    if (back) { offer = null; unpoll(); return; }
    unlock();
    if (mine !== turn) return;
    settle(r);
    unpoll(); d.changed();
  }

  return {
    began(m) {
      const before = going ? offer?.room : null, streak = before?.streak ?? null, stats = S.profile ? S.stats[S.profile.id] : undefined;
      if (streak !== null && stats) stats.rewardStreak = streak;   // the settlement takes it into its hold again with the first tick
      if (run) { clearInterval(run.timer); run = null; dropOnlineReturn(d.kv); }
      const mine = ++turn;
      if (m.result.playlist || o.conn.policy.bracket || !m.peer || !m.seat()) { if (release) { clear(); unlock(); } return; }   // the event and the tournament have their own way back
      const start = (): void => {
        run = { m, chain: chainOf(m.result.seed), pushed: 0, check: before?.check ?? null, wroteAt: 0, timer: setInterval(() => { digest(); if (!running() || Math.abs(d.wallNow() - run!.wroteAt) >= WRITE_MS) write(); }, POLL_MS) };   // what the closed page had checked holds until there is more
        o.onEnd = stop;
        write();
      };
      if (release) { start(); return; }
      void (async () => {
        const lock = await d.lock.take();   // before the store: another page may keep its match there
        if (!lock) return;
        const c = await d.certificate();
        if (mine !== turn || !c || !await d.keys.put(c) || mine !== turn) { lock(); return; }
        release = lock; start();
      })();
    },
    left() {
      if (run) stop(); else forget();
    },
    view() {
      const r = offer;
      if (!r || r.profileId !== (S.profile?.id ?? null)) return null;
      const base = { opponent: r.opponent, sets: [r.sets[r.side], r.sets[1 - r.side]!] as const, score: [r.score[r.side], r.score[1 - r.side]!] as const };
      if (!r.room) return { ...base, state: 'over' };
      if (going) return { ...base, state: 'joining' };
      return r.account === d.account() ? { ...base, state: 'away', seconds: Math.ceil(returnLeft(r, r.room, d.wallNow()) / 1000), counts: r.counts } : null;
    },
    go: () => { void go(); },
    dismiss() { if (!going) forget(); },
    async look() {
      if (poll !== undefined || run) return;
      poll = setInterval(() => { void step(); }, 1_000);
      await step();
    },
  };
}
