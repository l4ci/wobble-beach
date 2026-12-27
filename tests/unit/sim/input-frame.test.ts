import { describe, expect, it } from 'vitest';
import { FNV_OFFSET, mix } from '../../../src/sim/checksum';
import { canonical, equal, flagsOf, fromFlags, IDLE, mixHash } from '../../../src/sim/input-frame';
import { AXIS_STEPS, DRAG_STEP } from '../../../src/sim/input-grid';
import { decodeReplay, encodeReplay } from '../../../src/storage/replay-codec';
import type { InputFrame } from '../../../src/sim/types';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { ReplayMeta } from '../../../src/storage/replay-codec';

// Deterministic generator over the whole field space, including -0 and null drag.
function frames(n: number): InputFrame[] {
  let s = 12345;
  const r = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return Array.from({ length: n }, () => ({
    left: r() < .5, right: r() < .5, jump: r() < .5, jumpPressed: r() < .5,
    axis: r() < .1 ? -0 : Math.round((r() * 2 - 1) * AXIS_STEPS) / AXIS_STEPS,
    dragX: r() < .4 ? null : r() < .1 ? -0 : Math.round(r() * 1280) * DRAG_STEP,
  }));
}
const meta: ReplayMeta = { id: 'r1', createdAt: 1, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
  faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['#a', '#b'], ['#c', '#d']], ballStyle: 0, build: 'test',
  marks: [], finalChecksum: 0, score: [0, 0], sets: [0, 0] };
// A new InputFrame field fails to compile here until it is listed, so the tests below cover it.
type BaseKey = Exclude<keyof InputFrame, 'crouch' | 'dive'>;   // the playtest moves (#2982) have their own tests
const FIELDS = Object.keys({ left: 0, right: 0, axis: 0, jump: 0, jumpPressed: 0, dragX: 0 } satisfies Record<BaseKey, 0>) as BaseKey[];
const other = (f: InputFrame, k: BaseKey): InputFrame => {
  const v = f[k];
  return { ...f, [k]: typeof v === 'boolean' ? !v : v === null ? 0 : v + 1 };
};

describe('input-frame', () => {
  const sample = frames(300);

  it('equal: reflexive, and every field counts', () => {
    for (const f of sample) {
      expect(equal(f, { ...f })).toBe(true);
      for (const k of FIELDS) expect(equal(f, other(f, k)), k).toBe(false);
    }
    expect(equal(IDLE, { ...IDLE, dragX: 0 })).toBe(false);
  });

  it('mixHash: pinned to the wire formula and sensitive to every field', () => {
    for (const f of sample) {
      const expected = [f.left ? 1 : 0, f.right ? 1 : 0, f.axis + 0, f.jump ? 1 : 0, f.jumpPressed ? 1 : 0, f.dragX === null ? NaN : f.dragX + 0].reduce(mix, FNV_OFFSET);
      expect(mixHash(FNV_OFFSET, f)).toBe(expected);
      for (const k of FIELDS) expect(mixHash(FNV_OFFSET, other(f, k)), k).not.toBe(mixHash(FNV_OFFSET, f));
    }
    expect(mixHash(FNV_OFFSET, { ...IDLE, axis: -0 })).toBe(mixHash(FNV_OFFSET, IDLE));
  });

  it('canonical: drops keys that are not frame fields', () => {
    expect(canonical({ ...IDLE, extra: 1, x: 'y' } as unknown as InputFrame)).toEqual(IDLE);
    expect(Object.keys(canonical({ ...IDLE, extra: 1 } as unknown as InputFrame))).toEqual(Object.keys(IDLE));
  });
  it('canonical: survives a JSON round trip, drops -0, keeps the rest', () => {
    for (const f of sample) {
      const c = canonical(f);
      expect(equal(c, JSON.parse(JSON.stringify(c)))).toBe(true);
      expect(Object.is(c.axis, -0)).toBe(false);
      expect(Object.is(c.dragX, -0)).toBe(false);
      expect(mixHash(FNV_OFFSET, c)).toBe(mixHash(FNV_OFFSET, f));
      expect(equal(c, f)).toBe(true);
    }
  });

  it('flags: round trip for all 16 combinations', () => {
    for (let flags = 0; flags < 16; flags++) expect(flagsOf(fromFlags(flags, 0, null))).toBe(flags);
  });

  it('replay codec: round trip of generated frames', () => {
    const log = { seed: 7, rules: { mode: 'bot' as const, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 as const }, frames: sample.map((f, i) => [canonical(f), canonical(sample[(i + 1) % sample.length]!)] as [InputFrame, InputFrame]) };
    expect(decodeReplay(encodeReplay(log, meta)).frames).toEqual(log.frames);
  });
});
