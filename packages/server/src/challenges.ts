import { CHALLENGE_AWAY_TIMEOUT_MS, CHALLENGE_RESERVATION_MS, CHALLENGE_SENDS_PER_MINUTE, CHALLENGE_TIMEOUT_MS, decodeTeamChallenge, isChallengeSendCode, isStandardChallengeRulesCode, type ChallengeClientMsg, type ChallengeServerMsg } from '@wobble/shared';
import type { PresenceConnection } from './presence';
import type { Rooms } from './rooms';

/** An explicit decline gives the receiver a short pause from new incoming challenges. */
export const CHALLENGE_DECLINE_COOLDOWN_MS = 20_000;
/** The friend whose challenge was declined waits longer than everyone else before asking the same player again. */
export const CHALLENGE_DECLINE_PAIR_COOLDOWN_MS = 120_000;

type Reason = Extract<ChallengeServerMsg, { t: 'challenge-ended' }>['reason'];
export interface ChallengePeer { publicId: string; connections: readonly PresenceConnection[] }
export interface ChallengesOptions {
  now(): number;
  newId(): string;
  rooms: Pick<Rooms, 'reserveChallenge' | 'hasChallengeReservation' | 'challengeHeld'>;
  peer(account: string): ChallengePeer | undefined;
  account(publicId: string): string | undefined;
  /** `away`: `b` was sent a message and need not be connected. */
  eligible(a: string, b: string, away?: boolean): Reason | undefined;
}
/** A friend whose game is not open: `send` sends the message once the invite stands (#3210). */
export interface ChallengeAway { account: string; send(): void }
export interface ChallengeCheck { readonly accounts: readonly [string, string]; complete(allowed: boolean): void }

interface Pending { id: string; from: string; to: string; sender: PresenceConnection; receivers: PresenceConnection[]; expiresAt: number; rules?: string; answering?: PresenceConnection; /** The receiver was sent a message: the invite waits for them. */ away?: true }

/** Clock-injected synchronous challenge transitions; socket/account lifecycle belongs to presence. */
export function createChallenges({ now, newId, rooms, peer, account, eligible }: ChallengesOptions) {
  const pending = new Map<string, Pending>();
  /** After an accept, until the match starts: at most the reservation time, and no longer than the two hold the room. */
  const occupied = new Map<string, { until: number; code: string }>();
  const sends = new Map<string, number[]>();
  const declinedUntil = new Map<string, number>();
  // Directed pair `from>to`: only the declined challenger waits; the decliner may still ask. Entries leave at expiry in `sweep`,
  // and a reconnect or an ended friendship keeps them, so neither opens a way around the pause.
  const declinedPairUntil = new Map<string, number>();
  const pairKey = (from: string, to: string): string => `${from}>${to}`;
  const finish = (p: Pending, reason: Reason): void => {
    if (!pending.delete(p.id)) return;
    const msg: ChallengeServerMsg = { t: 'challenge-ended', id: p.id, reason };
    p.sender.send(msg);
    for (const c of p.receivers) c.send(msg);
  };
  const sweep = (): void => {
    const t = now();
    for (const [id, until] of declinedUntil) if (until <= t) declinedUntil.delete(id);
    for (const [key, until] of declinedPairUntil) if (until <= t) declinedPairUntil.delete(key);
    for (const [id, o] of occupied) if (o.until <= t || !rooms.challengeHeld(o.code)) occupied.delete(id);
    for (const p of pending.values()) if (p.expiresAt <= t) finish(p, 'no-answer');
    for (const [id, times] of sends) {
      const live = times.filter(at => t - at < 60_000);
      if (live.length) sends.set(id, live); else sends.delete(id);
    }
  };
  /** An invitation to two against two reaches only the tabs that read it (#3248). */
  const reads = (c: PresenceConnection, rules: string | undefined): boolean => !!c.team || !decodeTeamChallenge(rules);
  const offer = (p: Pending, c: PresenceConnection): void => c.send({ t: 'challenge-offer', id: p.id, publicId: peer(p.from)!.publicId, expiresAt: p.expiresAt, serverTime: now(), ...(p.rules === undefined || isStandardChallengeRulesCode(p.rules) ? {} : { rules: p.rules }) });
  const refusal = (id: string, target: string, rules: string | undefined, away?: boolean): 'unavailable' | 'pending' | 'busy' | undefined => {
    if (eligible(id, target, away)) return 'unavailable';
    // Every open tab of the friend runs a game from before two against two: nobody there could answer.
    if (!away && !peer(target)?.connections.some(c => reads(c, rules))) return 'unavailable';
    for (const p of pending.values()) if ((p.from === id && p.to === target) || (p.from === target && p.to === id)) return 'pending';
    // The sender's own unclaimed room must not read as the friend being busy: `unavailable` is a reason every client version already shows neutrally.
    if (occupied.has(id) || rooms.hasChallengeReservation(id)) return 'unavailable';
    // An invite that waits for a friend who has not arrived does not make that friend busy.
    const holds = (p: Pending, who: string): boolean => p.from === who || (p.to === who && !(p.away && !p.receivers.length));
    const active = [...pending.values()].some(p => holds(p, id) || holds(p, target));
    if (occupied.has(target) || active || declinedUntil.has(target) || declinedPairUntil.has(pairKey(id, target)) || rooms.hasChallengeReservation(target)) return 'busy';
    return undefined;
  };
  const deliver = (id: string, conn: PresenceConnection, msg: ChallengeClientMsg, away?: ChallengeAway): void => {
    sweep();
    if (!peer(id)?.connections.includes(conn)) return;
    if (msg.t === 'challenge-send') {
      const target = away?.account ?? account(msg.publicId);
      const reason = !target || target === id ? 'unavailable' : refusal(id, target, msg.rules, !!away);
      if (reason || !target) { conn.send({ t: 'challenge-error', reason: reason ?? 'unavailable' }); return; }
      const p: Pending = { id: newId(), from: id, to: target, sender: conn, receivers: [...peer(target)?.connections ?? []].filter(c => reads(c, msg.rules)), expiresAt: now() + (away ? CHALLENGE_AWAY_TIMEOUT_MS : CHALLENGE_TIMEOUT_MS), ...(msg.rules === undefined ? {} : { rules: msg.rules }), ...(away ? { away: true as const } : {}) };
      pending.set(p.id, p);
      conn.send({ t: 'challenge-pending', id: p.id, publicId: msg.publicId, expiresAt: p.expiresAt, serverTime: now() });
      for (const c of p.receivers) offer(p, c);
      away?.send();
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return;
    if (msg.t === 'challenge-cancel') { if (p.from === id && p.sender === conn) finish(p, 'cancelled'); return; }
    if (p.to !== id || !p.receivers.includes(conn)) return;
    const reason = occupied.has(p.from) || occupied.has(p.to) || rooms.hasChallengeReservation(p.from) || rooms.hasChallengeReservation(p.to) ? 'busy' : eligible(p.from, p.to, p.away);
    if (reason) { finish(p, reason); return; }
    if (!msg.accept) { declinedUntil.set(p.to, now() + CHALLENGE_DECLINE_COOLDOWN_MS); declinedPairUntil.set(pairKey(p.from, p.to), now() + CHALLENGE_DECLINE_PAIR_COOLDOWN_MS); finish(p, 'declined'); return; }
    const room = rooms.reserveChallenge([p.from, p.to]);
    if ('error' in room) { finish(p, room.error === 'busy' ? 'busy' : 'unavailable'); return; }
    pending.delete(p.id);
    const held = { until: now() + CHALLENGE_RESERVATION_MS, code: room.code };
    occupied.set(p.from, held); occupied.set(p.to, held);
    p.sender.send({ t: 'challenge-accepted', id: p.id, code: room.code, role: 'host', seat: room.hostSeat });
    conn.send({ t: 'challenge-accepted', id: p.id, code: room.code, role: 'guest', seat: room.guestSeat });
    for (const c of p.receivers) if (c !== conn) c.send({ t: 'challenge-ended', id: p.id, reason: 'cancelled' });
    for (const other of pending.values()) if ([p.from, p.to].includes(other.from) || [p.from, p.to].includes(other.to)) finish(other, 'busy');
  };
  const charge = (id: string, conn: PresenceConnection): boolean => {
    const times = (sends.get(id) ?? []).filter(at => now() - at < 60_000);
    times.push(now()); sends.set(id, times);
    if (times.length <= CHALLENGE_SENDS_PER_MINUTE) return true;
    times.shift();
    conn.send({ t: 'challenge-error', reason: 'rate-limited' });
    return false;
  };
  const prepare = (id: string, conn: PresenceConnection, msg: ChallengeClientMsg, away?: ChallengeAway, charged = false): ChallengeCheck | null => {
    sweep();
    if (!peer(id)?.connections.includes(conn)) return null;
    if (msg.t === 'challenge-cancel') { deliver(id, conn, msg); return null; }
    if (msg.t === 'challenge-answer' && !msg.accept) {
      const p = pending.get(msg.id);
      if (p && p.to === id && p.receivers.includes(conn) && !p.answering) deliver(id, conn, msg);
      return null;
    }
    let target: string | undefined;
    let expected: Pending | undefined;
    if (msg.t === 'challenge-send') {
      if (!charged && !charge(id, conn)) return null;
      if (msg.rules !== undefined && !isChallengeSendCode(msg.rules)) { conn.send({ t: 'challenge-error', reason: 'unavailable' }); return null; }
      msg = { ...msg };
      target = away?.account ?? account(msg.publicId);
      if (!target || target === id) { conn.send({ t: 'challenge-error', reason: 'unavailable' }); return null; }
      const reason = refusal(id, target, msg.rules, !!away);
      if (reason) { conn.send({ t: 'challenge-error', reason }); return null; }
    } else {
      expected = pending.get(msg.id);
      if (!expected || expected.to !== id || !expected.receivers.includes(conn) || expected.answering) return null;
      expected.answering = conn;
      target = expected.from;
    }
    let completed = false;
    return {
      accounts: [id, target],
      complete(allowed) {
        if (completed) return;
        completed = true;
        sweep();
        if (!peer(id)?.connections.includes(conn)) return;
        if (msg.t === 'challenge-answer' && pending.get(msg.id) !== expected) return;
        if (!allowed) {
          if (msg.t === 'challenge-send') conn.send({ t: 'challenge-error', reason: 'unavailable' });
          else if (expected) finish(expected, 'unavailable');
          return;
        }
        deliver(id, conn, msg, away);
      },
    };
  };
  return {
    sweep, prepare, charge,
    pairPauses(): number { return declinedPairUntil.size; },
    message(id: string, conn: PresenceConnection, msg: ChallengeClientMsg): void { prepare(id, conn, msg)?.complete(true); },
    enterMatch(id: string): void { occupied.delete(id); },
    invalidate(id: string, reason: Reason, conn?: PresenceConnection): void {
      for (const p of pending.values()) {
        if (p.from !== id && p.to !== id) continue;
        // A receiver who was sent a message may lose a socket (the phone puts the game away): the invite goes on waiting.
        if (conn && p.away && p.to === id && reason === 'offline') {
          p.receivers = p.receivers.filter(c => c !== conn);
          if (p.answering === conn) delete p.answering;
          continue;
        }
        if (!conn || p.sender === conn || p.receivers.includes(conn)) finish(p, reason);
      }
    },
    recheck(): void { for (const p of pending.values()) { const reason = eligible(p.from, p.to, p.away); if (reason) finish(p, reason); } },
    /** A socket of `id` opened: an invite that waits for this player is offered on it. */
    arrived(id: string, conn: PresenceConnection): void {
      sweep();
      for (const p of pending.values()) if (p.away && p.to === id && !p.receivers.includes(conn) && reads(conn, p.rules)) { p.receivers.push(conn); offer(p, conn); }
    },
  };
}
