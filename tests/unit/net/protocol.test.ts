import { describe, expect, it } from 'vitest';
import { parseNetMsg } from '../../../src/net/protocol';

const frame = { left: false, right: true, axis: 0.5, jump: false, jumpPressed: false, dragX: null };
const term = { id: 2, winner: 1, reason: 'forfeit' };
const acct = { reason: 'menu', used: 10, elapsed: 5.5, held: 0, seq: 3 };
const ev = { sets: [1, 0], score: [3, 4], setScores: [[25, 20]] };
const cos = { ball: 'ball:logo', name: 'A', color: 'Red', skin: { id: 'bumps', parts: [] }, country: 'XX', level: null };
const m = { match: 7 };

/** One valid sample per variant and one-field-broken samples of it. Every `NetMsg['t']` has a row (the table itself fails to compile without a check). */
const TABLE: Record<string, { ok: object; bad: object[] }> = {
  'pause-intent': { ok: { ...m, seq: 1, reason: null, point: false }, bad: [{ match: -1, seq: 1, reason: null, point: false }, { ...m, seq: 1.5, reason: null, point: false }, { ...m, seq: 1, reason: 'x', point: false }] },
  'pause-state': { ok: { ...m, serial: 1, rev: 0, accounts: [acct, acct], point: true }, bad: [{ ...m, serial: 1, rev: 0, accounts: [acct], point: true }, { ...m, serial: 1, rev: 0, accounts: [acct, { ...acct, used: -1 }], point: true }] },
  'pause-state-ack': { ok: { ...m, rev: 1, seq: 1, point: false }, bad: [{ ...m, rev: '1', seq: 1, point: false }] },
  'pause-point': { ok: { ...m }, bad: [{ match: 'x' }] },
  'pause-sync': { ok: { ...m, seq: 1, reason: 'focus', point: false, serial: 2, reply: true, result: term }, bad: [{ ...m, seq: 1, reason: 'focus', point: false, serial: 2, result: { ...term, winner: 2 } }] },
  'pause-end-request': { ok: { ...m, rev: 1, seq: 1 }, bad: [{ ...m, rev: 1 }] },
  'pause-expire': { ok: { ...m, rev: 1, seq: 1 }, bad: [{ ...m, rev: -1, seq: 1 }] },
  'pause-prepare': { ok: { ...m, rev: 1, result: term }, bad: [{ ...m, rev: 1, result: { ...term, reason: 'x' } }] },
  'pause-accept': { ok: { ...m, rev: 1 }, bad: [{ ...m }] },
  'pause-commit': { ok: { ...m, result: term }, bad: [{ ...m, result: null }] },
  'afk-state': { ok: { v: 1, match: 7, serial: 3, elapsed: [100, 15_000] }, bad: [{ v: 2, match: 7, serial: 3, elapsed: [1, 1] }, { v: 1, match: 7, serial: 3, elapsed: [-1, 0] }, { v: 1, match: 7, serial: 3, elapsed: [NaN, 0] }, { v: 1, match: 7, serial: 1.5, elapsed: [1, 1] }, { v: 1, match: '7', serial: 3, elapsed: [1, 1] }, { v: 1, match: 7, serial: 3, elapsed: [0, 1e12] }] },
  'afk-cross': { ok: { ...m, tick: 9 }, bad: [{ ...m, tick: -1 }] },
  'afk-prepare': { ok: { ...m, epoch: 1, cutoff: 9, deadlines: [null, 5000] }, bad: [{ ...m, epoch: 1, cutoff: 9, deadlines: [null] }] },
  'afk-evidence': { ok: { ...m, epoch: 1, evidence: ev }, bad: [{ ...m, epoch: 1, evidence: { ...ev, sets: [1] } }, { ...m, epoch: 1, evidence: { ...ev, setScores: [[1, 2, 3]] } }] },
  'afk-commit': { ok: { ...m, epoch: 1, evidence: ev }, bad: [{ ...m, epoch: 1.5, evidence: ev }] },
  'afk-cancel': { ok: { ...m, epoch: 1 }, bad: [{ ...m }] },
  input: { ok: { tick: 4, frame }, bad: [{ tick: 4.5, frame }, { tick: -1, frame }, { tick: 4, frame: { ...frame, axis: '0.5' } }, { tick: 4, frame: { ...frame, axis: 7 } }, { tick: 4, frame: { ...frame, dragX: NaN } }, { tick: 4, frame: { ...frame, axis: 0.7 } }, { tick: 4, frame: { ...frame, dragX: 640.5 } }, { tick: 4, frame: { ...frame, left: 1 } }, { tick: 4 }] },
  checksum: { ok: { tick: 59, sum: 123, inputs: 0xffffffff }, bad: [{ tick: 59, sum: 1.5, inputs: 0 }, { tick: 59, sum: 0, inputs: -1 }] },
  hello: { ok: { build: 'b', rules: {}, seed: 5, cosmetics: cos }, bad: [{ build: 1, rules: {}, seed: 5, cosmetics: cos }] },   // body shape is the handshake's call (reject), not the guard's
  welcome: { ok: { cosmetics: cos, linkJoin: { id: 'h' } }, bad: [] },   // the handshake validates the body
  reject: { ok: { reason: 'version' }, bad: [{ reason: 7 }] },   // any string passes: the handshake maps an unknown one to invalid
  react: { ok: { match: 7, id: 'laugh' }, bad: [{ match: 7, id: 'poop' }, { match: 7, id: 3 }, { match: 7.5, id: 'laugh' }, { match: -1, id: 'laugh' }, { id: 'laugh' }, { match: 7, id: '__proto__' }] },
  ping: { ok: { n: 0 }, bad: [{ n: '0' }] },
  pong: { ok: { n: 3 }, bad: [{ n: 0.5 }] },
  netPing: { ok: { n: 1, match: 7 }, bad: [{ n: 1, match: 'x' }] },
  netPong: { ok: { n: 1 }, bad: [{ n: null }] },
  accept: { ok: {}, bad: [] },
  start: { ok: { delay: 3, maxPredictionTicks: 8 }, bad: [] },   // the handshake checks delay and prediction
  leave: { ok: { match: 7 }, bad: [{}, { match: -1 }] },
  giveUp: { ok: { match: 7 }, bad: [{}, { match: -1 }, { match: '7' }, { match: 7.5 }] },
  sync: { ok: { match: 7, next: 10, remoteNext: 0, verified: -1 }, bad: [{ match: 7, next: '10', remoteNext: 0, verified: -1 }, { match: 7, next: 1.5, remoteNext: 0, verified: -1 }, { match: 7, next: 10, remoteNext: 0, verified: -2 }, { next: 10, remoteNext: 0, verified: -1 }, { match: 7, next: 10, verified: -1 }, { match: 7, next: 10, remoteNext: 0 }] },
};

describe('parseNetMsg', () => {
  for (const [t, { ok, bad }] of Object.entries(TABLE)) {
    it(`${t}: accepts a valid message, rejects malformed ones`, () => {
      expect(parseNetMsg({ t, ...ok })).toEqual({ t, ...ok });
      for (const b of bad) expect(parseNetMsg({ t, ...b }), JSON.stringify(b)).toBeNull();
    });
  }
  it('afk-prepare: fractional and over-an-hour deadlines (performance.now clocks) pass the real guard', () => {
    for (const deadlines of [[16.67, null], [null, 3_600_000.5], [7_200_000.25, 0.1]]) {
      const msg = { t: 'afk-prepare', ...m, epoch: 1, cutoff: 9, deadlines };
      expect(parseNetMsg(JSON.parse(JSON.stringify(msg)))).toEqual(msg);
    }
    for (const deadlines of [[-1, null], [NaN, null], [null, Infinity]]) expect(parseNetMsg({ t: 'afk-prepare', ...m, epoch: 1, cutoff: 9, deadlines })).toBeNull();
  });
  it('giveUp: an unknown field changes nothing the receiver reads (the receiver picks its own end)', () => {
    const msg = parseNetMsg({ t: 'giveUp', match: 7, winner: 1, lapsed: true });
    expect(msg).toMatchObject({ t: 'giveUp', match: 7 });
  });
  it('rejects the variants no same-build peer sends (pause, resume)', () => {
    for (const v of [{ t: 'pause', reason: 'menu' }, { t: 'resume' }]) expect(parseNetMsg(v)).toBeNull();
  });
  it('rejects anything that is no known message', () => {
    for (const v of [null, undefined, 7, 'input', [], {}, { t: 7 }, { t: 'nope' }, { t: 'constructor' }, { t: '__proto__' }]) expect(parseNetMsg(v)).toBeNull();
  });
});
