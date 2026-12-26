import { describe, expect, it } from 'vitest';
import { batchInputs, HURRY_TICKS, QUIET_TICKS, unpack } from '../../../src/net/input-batch';
import { INPUTS_MAX, parseNetMsg, type NetMsg } from '../../../src/net/protocol';
import { IDLE } from '../../../src/sim/input-frame';
import type { InputFrame, Side } from '../../../src/sim/types';
import { rallyLog } from '../../engines/golden-logs';
import { commonCheckpoint, createExperiencePeer, scripted } from '../../engines/online-experience';
import { lossyLink } from './lossy-link';

const TICK_MS = 1000 / 60, RIGHT: InputFrame = { ...IDLE, right: true, axis: 1 };
const input = (tick: number, frame: InputFrame = IDLE): NetMsg => ({ t: 'input', tick, frame });
const checksum = (tick: number): NetMsg => ({ t: 'checksum', tick, sum: 5, inputs: 6 });

/** A batch on a wire that records; `sent` is what crossed it, one list of single messages per wire message. */
function batch(nearLimit?: () => boolean) {
  const wire: NetMsg[] = [];
  let receive: (m: NetMsg) => void = () => {};
  const line = batchInputs({ send: m => { wire.push(m); }, onMessage: cb => { receive = cb; return () => {}; } }, nearLimit);
  return { line, wire, sent: () => wire.map(unpack), deliver: (m: NetMsg) => receive(m) };
}

/** A pointer that never rests: every frame differs from the one before. */
const dragging = (side: Side) => (tick: number): InputFrame => {
  const p = (tick + side * 17) % 60;
  return { ...IDLE, dragX: 100 + side * 400 + 6 * Math.min(p, 60 - p) };
};
const PLAYERS = { 'moves with keys': scripted, 'drags without a pause': dragging, 'stands still': () => () => IDLE };

/** Two production runners for `seconds` at a 60 ms round trip: messages and bytes a second and side, counted from second 1 on (the first change may use up the credit a match starts with), and how long a changed frame takes to arrive. */
function measure(player: (side: Side) => (tick: number) => InputFrame, packed: boolean, seconds = 20) {
  const log = rallyLog(), link = lossyLink({ seed: 1, loss: 0, latency: 30, rto: 250 });
  let now = 0, messages = 0, bytes = 0;
  const waits: number[] = [], sampledAt = [new Map<number, number>(), new Map<number, number>()];
  const peers = ([0, 1] as const).map(side => createExperiencePeer({
    side, delay: 3, turbo: false, rules: log.rules, seed: log.seed, now: () => now, batch: packed,
    input: tick => { sampledAt[side]!.set(tick, now); return player(side)(tick); },
    channel: {
      send(m) { if (now >= 1000) { messages++; bytes += JSON.stringify(m).length; } link.ends[side].send(m); },
      onMessage: cb => link.ends[side].onMessage(m => {
        const from = player(1 - side as Side);
        for (const x of unpack(m)) if (x.t === 'input' && x.tick > 0 && JSON.stringify(from(x.tick)) !== JSON.stringify(from(x.tick - 1))) waits.push(now - sampledAt[1 - side]!.get(x.tick)!);
        cb(m);
      }),
    },
  }));
  for (let frame = 1; frame <= seconds * 60; frame++) {
    while (now < Math.ceil(frame * TICK_MS)) { now++; link.advance(); }
    for (const p of peers) { p.tick(); p.draw(now); }
  }
  const checkpoint = commonCheckpoint(peers.map(p => p.sums)), results = peers.map(p => p.result());
  for (const p of peers) p.runner.dispose();
  return { messages: messages / 2 / (seconds - 1), bytes: bytes / 2 / (seconds - 1), waitMs: waits.reduce((a, b) => a + b, 0) / Math.max(1, waits.length),
    corrections: results.reduce((n, r) => n + r.net.corrections, 0), stalls: results.reduce((n, r) => n + r.stallMs.length, 0), checkpoint };
}

describe('messages of a running match (#2890)', () => {
  it.each(Object.entries(PLAYERS))('a player who %s sends at most half of the messages, at most one tick later, and plays the same match', (name, player) => {
    const before = measure(player, false), after = measure(player, true);
    console.info(`[#2890] ${JSON.stringify({ name, before: { ...before, checkpoint: undefined }, after: { ...after, checkpoint: undefined } })}`);
    expect(before.messages).toBeGreaterThan(60);
    expect(after.messages).toBeLessThanOrEqual(before.messages / 2);
    expect(after.waitMs - before.waitMs).toBeLessThanOrEqual(TICK_MS);
    expect([after.corrections, after.stalls]).toEqual([before.corrections, before.stalls]);
    const { tick, sums } = after.checkpoint;
    expect(tick).toBeGreaterThan(1000);
    expect(sums[0]).toBe(sums[1]);
    expect(before.checkpoint.sums[0]).toBeDefined();
  });
});

describe('batchInputs', () => {
  it('sends a change on its own tick and bundles what the other side predicts anyway', () => {
    const b = batch();
    b.line.send(input(0, RIGHT));
    expect(b.sent()).toEqual([[input(0, RIGHT)]]);
    for (let t = 1; t <= QUIET_TICKS; t++) b.line.send(input(t, RIGHT));
    expect(b.sent()[1]).toEqual(Array.from({ length: QUIET_TICKS }, (_, i) => input(i + 1, RIGHT)));
    expect(b.wire).toHaveLength(2);
  });

  it('treats the end of a jump edge as predicted, the way the other side does', () => {
    const b = batch(), jump = { ...IDLE, jump: true, jumpPressed: true };
    b.line.send(input(0, jump));
    b.line.send(input(1, { ...jump, jumpPressed: false }));
    expect(b.wire).toHaveLength(1);
  });

  it('constant change goes out every second tick, with no frame left out', () => {
    const b = batch();
    for (let t = 0; t < 600; t++) b.line.send(input(t, { ...IDLE, dragX: t }));
    b.line.flush();
    expect(b.wire.length).toBeLessThanOrEqual(302);
    expect(b.sent().flat()).toEqual(Array.from({ length: 600 }, (_, t) => input(t, { ...IDLE, dragX: t })));
    expect(Math.max(...b.sent().map(m => m.length))).toBeLessThanOrEqual(2);
  });

  it('a checkpoint travels with the next frames; without frames it goes alone', () => {
    const b = batch();
    b.line.send(input(0)); b.line.send(checksum(29)); b.line.send(input(1)); b.line.send(input(2));
    expect(b.sent()).toEqual([[input(0), input(1), input(2), checksum(29)]]);
    b.line.send(checksum(59)); b.line.flush();
    expect(b.wire[1]).toEqual(checksum(59));
  });

  it('every other message sends what waits first; a ping does not', () => {
    const b = batch(), giveUp: NetMsg = { t: 'giveUp', match: 1 }, ping: NetMsg = { t: 'netPing', n: 1 };
    b.line.send(input(0)); b.line.send(ping);
    expect(b.sent()).toEqual([[ping]]);
    b.line.send(giveUp);
    expect(b.sent()).toEqual([[ping], [input(0)], [giveUp]]);
  });

  it('a gap in the ticks starts a new message', () => {
    const b = batch();
    b.line.send(input(4)); b.line.send(input(9)); b.line.flush();
    expect(b.sent()).toEqual([[input(4)], [input(9)]]);
  });

  it('a side close to its prediction limit asks the other side to hurry, and that side then waits less', () => {
    const asking = batch(() => true), asked = batch();
    for (let t = 0; t < QUIET_TICKS; t++) asking.line.send(input(t));
    const wish = asking.wire[0]!;
    expect(wish).toMatchObject({ t: 'inputs', hurry: true });
    asked.line.onMessage(() => {}); asked.deliver(wish);
    for (let t = 0; t < HURRY_TICKS; t++) asked.line.send(input(t));
    expect(asked.sent()).toEqual([Array.from({ length: HURRY_TICKS }, (_, t) => input(t))]);
  });

  it('what it sends passes the guard of the receiver, which hears single messages', () => {
    const b = batch(), heard: NetMsg[] = [];
    b.line.onMessage(m => heard.push(m));
    b.line.send(input(0)); b.line.send(input(1, RIGHT)); b.line.send(checksum(29)); b.line.flush();
    for (const m of b.wire) { const parsed = parseNetMsg(JSON.parse(JSON.stringify(m))); expect(parsed).not.toBeNull(); b.deliver(parsed!); }
    expect(heard).toEqual([input(0), input(1, RIGHT), checksum(29)]);
  });

  it.each([
    ['no runs field', { t: 'inputs', tick: 0 }], ['a negative tick', { t: 'inputs', tick: -1, runs: [{ frame: IDLE }] }],
    ['an endless run', { t: 'inputs', tick: 0, runs: [{ n: INPUTS_MAX + 1, frame: IDLE }] }], ['a run of nothing', { t: 'inputs', tick: 0, runs: [{ n: 0, frame: IDLE }] }],
    ['too many runs', { t: 'inputs', tick: 0, runs: Array.from({ length: INPUTS_MAX + 1 }, () => ({ frame: IDLE })) }],
    ['a broken frame', { t: 'inputs', tick: 0, runs: [{ frame: { ...IDLE, axis: 2 } }] }], ['a broken checkpoint', { t: 'inputs', tick: 0, runs: [{ frame: IDLE }], checkpoint: { tick: 1, sum: -1, inputs: 0 } }],
  ])('the guard drops a message with %s', (_name, msg) => { expect(parseNetMsg(msg)).toBeNull(); });
});
