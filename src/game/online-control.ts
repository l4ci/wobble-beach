import { PAUSE_ABANDON_MS, PAUSE_BUDGET_MS, PEER_CLOCK_SLACK_MS, SCORELESS_ABANDON_MS } from '../config/net';
import type { PauseReason, PauseSnapshot, PauseTerminal, PauseWire } from '../net/protocol';
import type { Side } from '../sim/types';

/** Control-plane ordering is separate from lockstep. Only the host proposes a result; the guest
 * validates its current intent before acknowledging. No peer persists an independent winner. */
export interface PauseControl {
  change(reason: PauseReason | null): void;
  receive(msg: PauseWire): void;
  tick(): void;
  requestEnd(): void;
  disconnect(): void;
  reconnect(): void;
  readonly result: PauseTerminal | null;
  readonly playing: boolean;
  readonly confirmedScoreless: boolean;
  readonly accounts: PauseSnapshot['accounts'];
  readonly canEnd: boolean;
  readonly point: boolean;
  readonly locked: boolean;
  readonly left: number;
  /** Both sides are paused: `left` is frozen and no automatic end can fire. */
  readonly held: boolean;
}
export function createPauseControl(d: {
  side: Side; match: number; now(): number; hasPoint(): boolean;
  send(msg: PauseWire): void; changed(reasons: [PauseReason | null, PauseReason | null]): void;
  ended(result: PauseTerminal): void;
  reconnected(): void;
}): PauseControl {
  // seq orders each player's intents, rev identifies the host's joint decision epoch, and
  // serial orders time snapshots within that epoch. Old snapshots must never restart a clock.
  let rev = 0, agreed = -1, seq = 0, remoteSeq = 0, point = false, serial = 0, heardSerial = -1;
  let desired: PauseReason | null = null;
  let recoveryIntent: { seq: number; reason: PauseReason | null } | null = null;
  let terminal: PauseTerminal | null = null, pending: PauseTerminal | null = null;
  let accepted: PauseTerminal | null = null;
  let connected = true, restoring = false, resumePending = false;
  // The guest's own pause time, measured on its own clock: a host snapshot never overwrites it.
  // `point` may come from the host (its sim runs ahead of a paused guest); a forfeit against the guest needs `ownPoint`.
  let ownPoint = false;
  let ownUsed = 0, ownSince: number | null = null;
  const ownPaused = (): number => ownUsed + (ownSince !== null ? Math.max(0, d.now() - ownSince) : 0);
  const ownStop = (): void => { ownUsed = ownPaused(); ownSince = null; };
  let snapshotAt = d.now();
  let accounts: PauseSnapshot['accounts'] = [
    { reason: null, used: 0, elapsed: 0, held: 0, seq: 0 }, { reason: null, used: 0, elapsed: 0, held: 0, seq: 0 },
  ];
  const waiting = new Map<number, Extract<PauseWire, { t: 'pause-intent' }>>();
  const unconfirmed = new Map<number, Extract<PauseWire, { t: 'pause-intent' }>>();
  const advertise = (): void => {
    if (d.side === 1 && connected && !terminal) for (const intent of unconfirmed.values()) d.send(intent);
  };
  const bothPaused = (): boolean => accounts.every(a => a.reason);
  const current = (): PauseSnapshot['accounts'] => {
    const dt = Math.max(0, d.now() - snapshotAt), hold = bothPaused();
    return accounts.map(a => ({ ...a,
      elapsed: a.elapsed + (connected && a.reason ? dt : 0),
      held: a.held + (connected && hold ? dt : 0),
    })) as PauseSnapshot['accounts'];
  };
  /** Time on the auto-end clock: the pause so far minus the stretches both sides were paused. */
  const running = (a: PauseSnapshot['accounts'][number]): number => a.elapsed - a.held;
  const remember = (): void => { accounts = current(); snapshotAt = d.now(); };
  const snapshot = (): void => {
    d.send({ t: 'pause-state', match: d.match, serial: ++serial, rev, accounts: current(), point });
  };
  const sync = (reply = false): void => {
    // Only the opening checkpoint may skip offline versions. Later changes travel as
    // ordered intents, even if a sync retry/reply overtakes the original checkpoint.
    const intent = recoveryIntent ?? { seq, reason: desired };
    d.send({ t: 'pause-sync', match: d.match, ...intent, point: point || d.hasPoint(), serial, reply, result: terminal });
  };
  const notify = (): void => d.changed(accounts.map(a => a.reason) as [PauseReason | null, PauseReason | null]);
  const observePoint = (): void => {
    if (d.hasPoint()) ownPoint = true;
    if (point || !d.hasPoint()) return;
    point = true;
    if (d.side === 0) { rev++; agreed = -1; pending = null; snapshot(); } else d.send({ t: 'pause-point', match: d.match });
  };
  const eligible = (side: Side): boolean => {
    const a = current(), other = a[1 - side]!;
    return point && !a[side].reason && !!other.reason && other.used + other.elapsed >= PAUSE_BUDGET_MS;
  };
  const automatic = (): PauseTerminal | null => {
    const a = current(), limit = point ? PAUSE_ABANDON_MS : SCORELESS_ABANDON_MS;
    if (a.every(p => p.reason)) return null;   // both paused: nobody waits, the clock holds
    const due = a.map(p => !!p.reason && running(p) >= limit);
    if (!due.some(Boolean)) return null;
    if (!point) return { id: rev, winner: null, reason: 'scoreless' };
    const loser = due[0] ? 0 : 1;
    return { id: rev, winner: loser === 0 ? 1 : 0, reason: 'forfeit' };
  };
  const propose = (requester: Side): void => {
    if (terminal || pending || agreed !== rev || !eligible(requester)) return;
    pending = automatic() ?? { id: rev, winner: requester, reason: 'forfeit' };
    snapshot();
    d.send({ t: 'pause-prepare', match: d.match, rev, result: pending });
  };
  const proposeAutomatic = (): void => {
    if (terminal || pending || agreed !== rev) return;
    pending = automatic();
    if (pending) { snapshot(); d.send({ t: 'pause-prepare', match: d.match, rev, result: pending }); }
  };
  const finish = (result: PauseTerminal): void => {
    if (terminal) return;
    terminal = result; pending = null; d.ended(result);
  };
  const apply = (side: Side, reason: PauseReason | null, version: number): void => {
    remember();
    const a = accounts[side];
    if (a.reason !== reason) {
      if (a.reason) a.used += a.elapsed;
      a.elapsed = 0; a.held = 0; a.reason = reason;
    }
    a.seq = version; resumePending = accounts.every(p => !p.reason); rev++; pending = null; agreed = -1;
    notify(); snapshot();
  };
  /** A forfeit against this guest needs its own proof: its pause intent and its own measured pause time. */
  const supported = (r: PauseTerminal, auto: boolean): boolean => {
    if (r.reason !== 'forfeit' || r.winner === d.side) return true;
    // Known limit: a guest that paused before its own sim reached the host's point has no `ownPoint`, so an honest forfeit
    // is refused and the pause stays open until the guest resumes. A guest cannot tell that from a forged claim.
    if (!ownPoint || desired === null || ownSince === null) return false;
    // The automatic end counts one continuous pause; the requested end counts every pause of the match.
    return auto ? d.now() - ownSince + PEER_CLOCK_SLACK_MS >= PAUSE_ABANDON_MS : ownPaused() + PEER_CLOCK_SLACK_MS >= PAUSE_BUDGET_MS;
  };
  return {
    get result() { return terminal; },
    get accounts() { return current(); },
    get canEnd() { return connected && !terminal && !pending && desired === null && eligible(d.side); },
    get point() { return point; },
    get playing() { return connected && !pending && desired === null && accounts.every(a => !a.reason) && (d.side === 0 ? !resumePending : accounts[1].seq === seq); },
    get confirmedScoreless() { return connected && !point && accounts.some(a => a.reason) && (d.side === 0 ? agreed === rev : accounts[1].seq === seq); },
    disconnect() {
      if (!connected) { restoring = false; return; }
      ownStop(); remember(); connected = false; restoring = false; pending = null; agreed = -1;
      for (const a of accounts) { a.used += a.elapsed; a.elapsed = 0; a.held = 0; }
    },
    reconnect() {
      recoveryIntent = { seq, reason: desired };
      if (desired !== null && ownSince === null) ownSince = d.now();
      unconfirmed.clear();
      restoring = true;
      sync();
    },
    get left() {
      const ages = current().filter(a => a.reason).map(running);
      return Math.max(0, Math.ceil(((point ? PAUSE_ABANDON_MS : SCORELESS_ABANDON_MS) - Math.max(0, ...ages)) / 1000));
    },
    get held() { return connected && !terminal && bothPaused(); },
    get locked() { return pending !== null || terminal !== null; },
    change(reason) {
      if (terminal || pending || desired === reason) return;
      observePoint(); desired = reason; seq++;
      if (reason === null) ownStop(); else if (ownSince === null && connected) ownSince = d.now();
      if (d.side === 1) unconfirmed.set(seq, { t: 'pause-intent', match: d.match, seq, reason, point });
      if (!connected) return;
      if (d.side === 0) apply(0, reason, seq);
      else advertise();
    },
    requestEnd() {
      observePoint();
      if (!connected || terminal || pending || desired !== null || !eligible(d.side)) return;
      if (d.side === 0) propose(0);
      else d.send({ t: 'pause-end-request', match: d.match, rev, seq });
    },
    tick() {
      observePoint();
      if (restoring) sync();
      advertise();
      if (d.side === 1 && connected && !terminal && !pending && automatic()) d.send({ t: 'pause-expire', match: d.match, rev, seq });
      if (d.side === 0 && connected && !terminal) {
        if (agreed !== rev) snapshot();
        else proposeAutomatic();
        if (pending) d.send({ t: 'pause-prepare', match: d.match, rev, result: pending });
      }
    },
    receive(msg) {
      if (msg.match !== d.match || (terminal && msg.t !== 'pause-sync') || (!connected && !(restoring && msg.t === 'pause-sync'))) return;
      observePoint();
      switch (msg.t) {
        case 'pause-sync':
          if (terminal) {
            if (restoring) { restoring = false; connected = true; d.reconnected(); }
            if (!msg.reply) sync(true);
            break;
          }
          // A lost commit is replayed only to a peer that accepted precisely this outcome.
          // An unrelated/stale terminal can never award a new result or restart the match.
          if (msg.result && accepted && msg.result.id === accepted.id && msg.result.winner === accepted.winner && msg.result.reason === accepted.reason) {
            restoring = false; connected = true; d.reconnected(); finish(accepted); break;
          }
          if (!restoring) { if (connected && !msg.reply) { sync(true); if (d.side === 0) snapshot(); } break; }
          restoring = false; connected = true; snapshotAt = d.now(); point ||= msg.point;
          if (d.side === 0) {
            waiting.clear(); remoteSeq = msg.seq;
            accounts[0].reason = desired; accounts[0].seq = seq;
            apply(1, msg.reason, msg.seq);
          } else { heardSerial = Math.max(heardSerial, msg.serial); }
          d.reconnected();
          // The host may still be restoring and drop this advertisement. Keep every
          // transition until an authoritative state confirms its sequence.
          advertise();
          if (!msg.reply) sync(true);
          break;
        case 'pause-point':
          if (d.side === 0 && !point) { point = true; rev++; agreed = -1; pending = null; snapshot(); }
          break;
        case 'pause-intent':
          if (d.side !== 0 || msg.seq <= remoteSeq) break;
          // A later pause may follow a resume that ends the previous continuous pause.
          // Only pause-sync above reconciles offline gaps; live transitions stay contiguous.
          waiting.set(msg.seq, msg);
          for (let next = waiting.get(remoteSeq + 1); next; next = waiting.get(remoteSeq + 1)) {
            waiting.delete(next.seq); remoteSeq = next.seq;
            point ||= next.point;
            apply(1, next.reason, next.seq);
          }
          break;
        case 'pause-state':
          if (d.side !== 1 || msg.rev < rev || msg.serial <= heardSerial) break;
          heardSerial = msg.serial;
          if (msg.rev !== rev) { pending = null; accepted = null; }
          rev = msg.rev; accounts = structuredClone(msg.accounts); snapshotAt = d.now(); point ||= msg.point;
          for (const version of unconfirmed.keys()) if (version <= accounts[1].seq) unconfirmed.delete(version);
          notify();
          d.send({ t: 'pause-state-ack', match: d.match, rev, seq, point });
          advertise();
          break;
        case 'pause-state-ack':
          if (d.side !== 0 || msg.rev !== rev || msg.seq !== accounts[1].seq) break;
          if (msg.point && !point) { point = true; rev++; agreed = -1; pending = null; snapshot(); break; }
          agreed = rev; resumePending = false;
          break;
        case 'pause-expire':
          if (d.side === 0 && msg.rev === rev && msg.seq === accounts[1].seq) proposeAutomatic();
          break;
        case 'pause-end-request':
          if (d.side === 0 && msg.rev === rev && msg.seq === accounts[1].seq) propose(1);
          break;
        case 'pause-prepare':
          if (d.side !== 1 || msg.rev !== rev || accounts[1].seq !== seq || msg.result.id !== rev) break;
          const auto = automatic();
          const matchesAuto = auto && auto.reason === msg.result.reason && auto.winner === msg.result.winner;
          if (!matchesAuto && !(msg.result.reason === 'forfeit' && msg.result.winner !== null && eligible(msg.result.winner))) break;
          if (!supported(msg.result, !!matchesAuto)) break;
          if (pending && (pending.winner !== msg.result.winner || pending.reason !== msg.result.reason)) break;
          pending = msg.result; accepted = msg.result;
          d.send({ t: 'pause-accept', match: d.match, rev });
          break;
        case 'pause-accept':
          if (d.side !== 0 || !pending || msg.rev !== rev) break;
          const result = pending;
          d.send({ t: 'pause-commit', match: d.match, result });
          if (connected && pending === result) finish(result);
          break;
        case 'pause-commit':
          if (d.side === 1 && pending && msg.result.id === pending.id && msg.result.winner === pending.winner && msg.result.reason === pending.reason) finish(pending);
          break;
      }
    },
  };
}
