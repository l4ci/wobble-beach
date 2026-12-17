import { describe, it, expect } from 'vitest';
import { ACTIVE_PROFILE, resolveActiveRef, effectiveDevice, effectivePairing, inputConflict, canAssignInput, padFallback } from '../../../src/profile/player-slots';
import type { Device } from '../../../src/config/types';
const all = { hasFine: true, hasCoarse: true, hasTilt: true, gamepads: 2 };

describe('resolveActiveRef', () => {
  it('resolves only the active sentinel', () => {
    expect(resolveActiveRef(ACTIVE_PROFILE, 'p1')).toBe('p1');
    expect(resolveActiveRef(ACTIVE_PROFILE, null)).toBeNull();
    expect(resolveActiveRef('p7', 'p1')).toBe('p7');
    expect(resolveActiveRef(null, 'p1')).toBeNull();
  });
});
describe('manual input assignments', () => {
  it.each(['mouse', 'wasd', 'arrows', 'tilt'] as Device[])('reports shared %s without changing either side', device => {
    const devices = [device, device];
    expect(inputConflict(devices, all)).toBe('shared');
    expect(devices).toEqual([device, device]);
  });
  it('permits separate keyboard halves, touch halves and two independent pads', () => {
    expect(inputConflict(['wasd', 'arrows'], all)).toBeNull();
    expect(inputConflict(['touch', 'touch'], all)).toBeNull();
    expect(inputConflict(['gamepad', 'gamepad'], all)).toBeNull();
    expect(inputConflict(['gamepad', 'mouse'], { ...all, gamepads: 1 })).toBeNull();
  });
  it('requires actual pad resources, including a single assigned pad', () => {
    expect(inputConflict(['gamepad', 'gamepad'], { ...all, gamepads: 1 })).toBe('gamepads');
    expect(inputConflict(['gamepad', 'mouse'], { ...all, gamepads: 0 })).toBe('gamepads');
  });
  it('does not silently replace unavailable legacy inputs or a local-coop tilt preference', () => {
    expect(inputConflict(['wasd', 'touch'], { ...all, hasFine: false })).toBe('unavailable');
    expect(inputConflict(['auto', 'arrows'], all)).toBe('unavailable');
    expect(inputConflict(['tilt', 'touch'], { ...all, localCoop: true })).toBe('tilt-local');
    expect(inputConflict(['tilt', 'touch'], all)).toBeNull();
  });
});
describe('permission fallback', () => {
  it('keeps a sensor collision visible until explicitly resolved', () => {
    expect(effectivePairing('tilt', 'tilt', false)).toEqual(['tilt', 'tilt']);
    expect(effectivePairing('tilt', 'tilt', true)).toEqual(['touch', 'touch']);
    expect(effectiveDevice('tilt', true)).toBe('touch');
    expect(effectiveDevice('wasd', true)).toBe('wasd');
  });
});


describe('local setup allocation', () => {
  const desktop = { hasFine: true, hasCoarse: false, hasTilt: false, gamepads: 0, localCoop: true };
  it.each([
    ['mouse', 'mouse', ['mouse', 'wasd']],
    ['wasd', 'arrows', ['wasd', 'arrows']],
    ['gamepad', 'arrows', ['mouse', 'arrows']],
    ['tilt', 'tilt', ['mouse', 'wasd']],
  ] as [Device, Device, Device[]][])('resolves %s/%s with the fewest changes', (a, b, expected) => {
    expect(effectivePairing(a, b, false, desktop)).toEqual(expected);
  });
  it('preserves independent touch halves and physical gamepad capacity', () => {
    expect(effectivePairing('touch', 'touch', false, { ...all, localCoop: true })).toEqual(['touch', 'touch']);
    expect(effectivePairing('gamepad', 'gamepad', false, all)).toEqual(['gamepad', 'gamepad']);
    expect(effectivePairing('gamepad', 'gamepad', false, { ...desktop, gamepads: 1 })).toEqual(['gamepad', 'mouse']);
  });
  it('returns the unresolved choices when no split exists', () => {
    const env = { ...desktop, hasFine: false, gamepads: 1 };
    expect(effectivePairing('gamepad', 'gamepad', false, env)).toEqual(['gamepad', 'gamepad']);
    expect(inputConflict(effectivePairing('gamepad', 'gamepad', false, env), env)).toBe('gamepads');
  });
});


it('disables only occupied or unavailable choices, permitting repair beside an unavailable input', () => {
  const env = { ...all, gamepads: 1, localCoop: true };
  expect(canAssignInput('mouse', 'mouse', env)).toBe(false);
  expect(canAssignInput('wasd', 'arrows', env)).toBe(true);
  expect(canAssignInput('touch', 'touch', env)).toBe(true);
  expect(canAssignInput('gamepad', 'gamepad', env)).toBe(false);
  expect(canAssignInput('gamepad', 'gamepad', all)).toBe(true);
  expect(canAssignInput('wasd', 'gamepad', { ...env, gamepads: 0 })).toBe(true);
  expect(canAssignInput('gamepad', 'mouse', { ...env, gamepads: 0 })).toBe(false);
  expect(canAssignInput('wasd', 'gamepad', { ...env, hasFine: false })).toBe(false);
});

describe('padFallback (#2572)', () => {
  const pads: [Device, Device] = ['gamepad', 'gamepad'];
  it('changes nothing without facts or when a side is not on a pad', () => {
    expect(padFallback(pads, null, all).devices).toEqual(pads);
    expect(padFallback(['wasd', 'gamepad'], { absent: [true, false], free: [] }, all)).toEqual({ devices: ['wasd', 'gamepad'], notices: [] });
  });
  it('hands free pads to absent sides in order, then the default keyboard of the side', () => {
    expect(padFallback(pads, { absent: [true, true], free: ['C'] }, { ...all, gamepads: 1 })).toEqual({
      devices: ['gamepad', 'arrows'], notices: [{ side: 0, device: 'gamepad', pad: 'C' }, { side: 1, device: 'arrows', pad: null }],
    });
    expect(padFallback(pads, { absent: [true, false], free: [] }, { ...all, gamepads: 1 }).devices).toEqual(['wasd', 'gamepad']);
    expect(padFallback(pads, { absent: [true, true], free: [] }, { ...all, gamepads: 0 }).devices).toEqual(['wasd', 'arrows']);
  });
  it('uses touch where there is no keyboard', () => {
    const touch = { hasFine: false, hasCoarse: true, hasTilt: false, gamepads: 1 };
    expect(padFallback(pads, { absent: [false, true], free: [] }, touch)).toEqual({ devices: ['gamepad', 'touch'], notices: [{ side: 1, device: 'touch', pad: null }] });
  });
});
