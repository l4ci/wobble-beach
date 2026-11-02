import type { PauseReason, PauseSnapshot, PauseTerminal, PauseWire } from '../net/protocol';
import type { Side } from '../sim/types';

/** Control-plane ordering is separate from lockstep. Only the host proposes a result; the guest
 * validates its current intent before acknowledging. No peer persists an independent winner. */
export interface PauseControl {
  change(reason: PauseReason | null): void;
  receive(msg: PauseWire): void;
  tick(): void;
  requestEnd(): void;
  readonly accounts: PauseSnapshot['accounts'];
  readonly canEnd: boolean;
  readonly point: boolean;
  readonly locked: boolean;
}
export function createPauseControl(d: {
  side: Side; match: number; now(): number; hasPoint(): boolean;
  send(msg: PauseWire): void; changed(reasons: [PauseReason | null, PauseReason | null]): void;
  ended(result: PauseTerminal): void;
}): PauseControl {
  let rev = 0, agreed = -1, seq = 0, remoteSeq = 0, point = false, serial = 0, heardSerial = -1;
  let desired: PauseReason | null = null;
  let terminal: PauseTerminal | null = null, pending: PauseTerminal | null = null;
  let snapshotAt = d.now();
  let accounts: PauseSnapshot['accounts'] = [
    { reason: null, used: 0, elapsed: 0, seq: 0 }, { reason: null, used: 0, elapsed: 0, seq: 0 },
  ];
  const waiting = new Map<number, Extract<PauseWire, { t: 'pause-intent' }>>();
  const current = (): PauseSnapshot['accounts'] => accounts.map(a => ({ ...a,
    elapsed: a.elapsed + (a.reason ? Math.max(0, d.now() - snapshotAt) : 0),
  })) as PauseSnapshot['accounts'];
  const remember = (): void => { accounts = current(); snapshotAt = d.now(); };
  const snapshot = (): void => {
    d.send({ t: 'pause-state', match: d.match, serial: ++serial, rev, accounts: current(), point });
  };
  const notify = (): void => d.changed(accounts.map(a => a.reason) as [PauseReason | null, PauseReason | null]);
  const observePoint = (): void => {
    if (point || !d.hasPoint()) return;
    point = true;
    if (d.side === 0) snapshot(); else d.send({ t: 'pause-point', match: d.match });
  };
  const eligible = (side: Side): boolean => {
    const a = current(), other = a[1 - side]!;
    return point && !a[side].reason && !!other.reason && other.used + other.elapsed >= 30_000;
  };
  const propose = (requester: Side): void => {
    if (terminal || pending || agreed !== rev || !eligible(requester)) return;
    pending = { id: rev, winner: requester, reason: 'forfeit' };
    d.send({ t: 'pause-prepare', match: d.match, rev, result: pending });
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
      a.elapsed = 0; a.reason = reason;
    }
    a.seq = version; rev++; pending = null; agreed = -1;
    notify(); snapshot();
  };
  return {
    get accounts() { return current(); },
    get canEnd() { return !terminal && !pending && desired === null && eligible(d.side); },
    get point() { return point; },
    get locked() { return pending !== null || terminal !== null; },
    change(reason) {
      if (terminal || pending || desired === reason) return;
      observePoint(); desired = reason; seq++;
      if (d.side === 0) apply(0, reason, seq);
      else d.send({ t: 'pause-intent', match: d.match, seq, reason, point });
    },
    requestEnd() {
      observePoint();
      if (terminal || pending || desired !== null || !eligible(d.side)) return;
      if (d.side === 0) propose(0);
      else d.send({ t: 'pause-end-request', match: d.match, rev, seq });
    },
    tick() {
      observePoint();
      if (d.side === 0 && !terminal) {
        if (agreed !== rev) snapshot();
        if (pending) d.send({ t: 'pause-prepare', match: d.match, rev, result: pending });
      }
    },
    receive(msg) {
      if (msg.match !== d.match || terminal) return;
      observePoint();
      switch (msg.t) {
        case 'pause-point':
          if (d.side === 0 && !point) { point = true; snapshot(); }
          break;
        case 'pause-intent':
          if (d.side !== 0 || !Number.isSafeInteger(msg.seq) || msg.seq <= remoteSeq) break;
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
          if (msg.rev !== rev) pending = null;
          rev = msg.rev; accounts = structuredClone(msg.accounts); snapshotAt = d.now(); point ||= msg.point;
          notify();
          d.send({ t: 'pause-state-ack', match: d.match, rev, seq, point });
          break;
        case 'pause-state-ack':
          if (d.side !== 0 || msg.rev !== rev || msg.seq !== accounts[1].seq) break;
          if (msg.point && !point) { point = true; snapshot(); }
          agreed = rev;
          break;
        case 'pause-end-request':
          if (d.side === 0 && msg.rev === rev && msg.seq === accounts[1].seq) propose(1);
          break;
        case 'pause-prepare':
          if (d.side !== 1 || msg.rev !== rev || accounts[1].seq !== seq || msg.result.id !== rev) break;
          if (msg.result.winner === null || !eligible(msg.result.winner)) break;
          pending = msg.result;
          d.send({ t: 'pause-accept', match: d.match, rev });
          break;
        case 'pause-accept':
          if (d.side !== 0 || !pending || msg.rev !== rev) break;
          d.send({ t: 'pause-commit', match: d.match, result: pending });
          finish(pending);
          break;
        case 'pause-commit':
          if (d.side === 1 && pending && msg.result.id === pending.id && msg.result.winner === pending.winner && msg.result.reason === pending.reason) finish(pending);
          break;
      }
    },
  };
}
