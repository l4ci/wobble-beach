import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { InputFrame } from '../../../src/sim/types';
import { MAX_TICKS, encodeInputBody, inputFrames, scanInputBody } from '../../../src/storage/input-body';
import { decodeReplay, encodeReplay, MAX_TICKS as REEXPORTED, type ReplayMeta } from '../../../src/storage/replay-codec';
import { driveLog } from '../../fixtures/conformance/conformance';

const f = (o: Partial<InputFrame> = {}): InputFrame => ({ left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null, ...o });
const meta: ReplayMeta = { id: 'r', createdAt: 1, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
  faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['#a', '#b'], ['#c', '#d']], ballStyle: 0, build: 't', marks: [],
  finalChecksum: 1, score: [0, 0], sets: [0, 0] };
const rules = { mode: 'bot' as const, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 as const };
const pairs = (frames: readonly (readonly [InputFrame, InputFrame])[]) => frames.map(p => [p[0], p[1]]);

describe('input body', () => {
  it('keeps MAX_TICKS and re-exports it from the replay codec', () => {
    expect(MAX_TICKS).toBe(648_000);
    expect(REEXPORTED).toBe(MAX_TICKS);
  });

  it('round-trips key, touch and repeated records through encode, scan and the generator', () => {
    const frames: [InputFrame, InputFrame][] = [
      [f(), f()], [f(), f()], [f({ left: true }), f({ right: true, jump: true, jumpPressed: true })],
      [f({ left: true }), f({ right: true, jump: true })], [f({ axis: 0.5, dragX: 0 }), f()], [f({ axis: 0.5, dragX: 3 }), f({ dragX: 800 })],
      [f({ axis: 0.5, dragX: 6 }), f({ dragX: 800 })], [f({ axis: 1, dragX: 9 }), f()], [f(), f()], [f(), f()], [f(), f()],
    ];
    const body = encodeInputBody(frames);
    expect(scanInputBody(body, frames.length)).toBe(true);
    expect(pairs([...inputFrames(body, frames.length)])).toEqual(pairs(frames));
  });

  it('round-trips the empty body', () => {
    expect(encodeInputBody([])).toBe('');
    expect(scanInputBody('', 0)).toBe(true);
    expect([...inputFrames('', 0)]).toEqual([]);
  });

  it('scan refuses a wrong length, bad tokens, a zero repeat, an overlong body and drift beyond the grid', () => {
    expect(scanInputBody('=*3', 3)).toBe(true);
    expect(scanInputBody('=*3', 2)).toBe(false);
    expect(scanInputBody('=*3', 4)).toBe(false);
    expect(scanInputBody('', 1)).toBe(false);
    expect(scanInputBody('=*0', 0)).toBe(false);
    expect(scanInputBody('=*0,=', 1)).toBe(false);
    expect(scanInputBody('Q1', 1)).toBe(false);
    expect(scanInputBody('F1/F1/F1', 1)).toBe(false);
    expect(scanInputBody('', 0)).toBe(true);
    expect(scanInputBody('=,', 1)).toBe(false);
    expect(scanInputBody('Aa*100000000', 100_000_000)).toBe(false);
    expect(scanInputBody('A100000*1000', 1000)).toBe(false);
  });

  it('the generator guards a malformed body or a length mismatch with Error("Invalid input body")', () => {
    expect(() => [...inputFrames('=*3', 2)]).toThrow('Invalid input body');
    expect(() => [...inputFrames('=*3', 4)]).toThrow('Invalid input body');
    expect(() => [...inputFrames('=*0', 0)]).toThrow('Invalid input body');
    expect(() => [...inputFrames('Q1', 1)]).toThrow('Invalid input body');
    expect(() => [...inputFrames('', 1)]).toThrow('Invalid input body');
  });

  it('yields exactly what decodeReplay yields for a recorded match', () => {
    const log = driveLog(11, { ...rules, level: 2 }, [2, 1]);
    const doc = encodeReplay(log, meta);
    expect(doc.length).toBe(log.frames.length);
    expect(pairs([...inputFrames(doc.body, doc.length)])).toEqual(pairs(decodeReplay(doc).frames));
    expect(pairs(decodeReplay(doc).frames)).toEqual(pairs(log.frames));
  });

  it('is lazy: the first frame of a 648,000-tick idle body does not expand the rest', () => {
    const body = `=*${MAX_TICKS}`;
    expect(scanInputBody(body, MAX_TICKS)).toBe(true);
    const gen = inputFrames(body, MAX_TICKS);
    const t = performance.now();
    const first = gen.next();
    expect(first.done).toBe(false);
    expect(first.value).toEqual([f(), f()]);
    expect(performance.now() - t).toBeLessThan(50);
    let taken = 1;
    for (const _ of gen) if (++taken === 1000) break;
    expect(taken).toBe(1000);
  });
});
