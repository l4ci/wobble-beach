import { expect, it } from 'vitest';
import { FLAGS_MAX, IDLE, canonical, equal, flagsOf, fromFlags, isFrame, mixHash } from '../../../src/sim/input-frame';

const crouch = { ...IDLE, crouch: true as const }, dive = { ...IDLE, crouch: true as const, dive: true as const };

it('crouch and dive survive the log and the wire copy (#2982)', () => {
  for (const f of [crouch, dive]) {
    expect(flagsOf(f)).toBeLessThanOrEqual(FLAGS_MAX);
    expect(fromFlags(flagsOf(f), 0, null)).toEqual(f);
    expect(canonical(f)).toEqual(f);
    expect(isFrame(f)).toBe(true);
  }
  expect(isFrame({ ...IDLE, crouch: 'yes' })).toBe(false);
});

it('a frame with a move differs from one without, and a frame without one stays as before (#2982)', () => {
  expect(equal(IDLE, crouch)).toBe(false);
  expect(new Set([IDLE, crouch, dive].map(f => mixHash(7, f))).size).toBe(3);
  expect(fromFlags(0, 0, null)).toStrictEqual({ ...IDLE });
  expect(canonical(IDLE)).toStrictEqual({ ...IDLE });
});
