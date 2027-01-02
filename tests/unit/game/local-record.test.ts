import { describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { LocalRecord } from '../../../src/game/local-record';
import { createAppState } from '../../../src/game/state';
import { checksumMatch } from '../../../src/sim/checksum';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const LEFT: InputFrame = { ...IDLE, left: true };
const match = () => createAppState({ createFxState, rng: seededRng(1) }).session.match;

describe('the record of a local match', () => {
  it('latches the inputs seen and logs a copy of each fed tick for the ticket', () => {
    const seen: [boolean, boolean] = [false, false], frame = { ...LEFT };
    const record = LocalRecord.start(seen, seededRng(2), 't1');
    record.feed([frame, IDLE], [], match());
    frame.left = false;
    record.feed([IDLE, IDLE], [], match());
    expect(seen).toEqual([true, false]);
    expect(record.ticket).toEqual({ id: 't1', frames: [[LEFT, IDLE], [IDLE, IDLE]] });
  });

  it('continues a stored match with the inputs it had, as copies', () => {
    const seen: [boolean, boolean] = [true, false], rng = seededRng(2);
    const record = LocalRecord.resume(seen, rng, null, 't1', [[IDLE, LEFT]]);
    expect(seen).toEqual([false, true]);
    expect(record.rng).toBe(rng);
    expect(record.ticket!.frames).toEqual([[IDLE, LEFT]]);
    expect(record.ticket!.frames[0]![1]).not.toBe(LEFT);
  });

  it('finishes once and keeps the random source for the ticks after', () => {
    const m = match(), upload = vi.fn(), rng = seededRng(2);
    const record = LocalRecord.start([false, false], rng, 't1');
    record.finish(m, upload);
    record.finish(m, upload);
    expect(upload.mock.calls).toEqual([[{ id: 't1', frames: [], checksum: checksumMatch(m) >>> 0 }]]);
    expect([record.rng, record.ticket]).toEqual([rng, null]);
  });

  it('gives up its ticket log and drops the random source', () => {
    const record = LocalRecord.start([false, false], seededRng(2), 't1');
    expect(record.abandon()).toEqual({ id: 't1', frames: [] });
    expect([record.rng, record.ticket, record.abandon()]).toEqual([null, null, null]);
  });
});
