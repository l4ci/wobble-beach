import { describe, it, expect } from 'vitest';
import {
  ACTIVE_PROFILE, resolveActiveRef, resolveAutoDevice, separateDevices, attachProfileDevice, canAdoptDevice, effectiveDevice, effectivePairing,
} from '../../../src/profile/player-slots';
import type { Device } from '../../../src/storage/types';

describe('resolveActiveRef (__active sentinel)', () => {
  it('maps the sentinel to the active profile id', () => {
    expect(resolveActiveRef(ACTIVE_PROFILE, 'p1')).toBe('p1');
  });
  it('maps the sentinel to null without an active profile', () => {
    expect(resolveActiveRef(ACTIVE_PROFILE, null)).toBeNull();
  });
  it('leaves real ids and null alone', () => {
    expect(resolveActiveRef('p7', 'p1')).toBe('p7');
    expect(resolveActiveRef(null, 'p1')).toBeNull();
  });
});

describe('resolveAutoDevice', () => {
  it('turns auto into a per-side keyboard half when a keyboard exists', () => {
    expect(resolveAutoDevice('auto', 0, true)).toBe('wasd');
    expect(resolveAutoDevice('auto', 1, true)).toBe('arrows');
  });
  it('turns auto into touch without a keyboard', () => {
    expect(resolveAutoDevice('auto', 0, false)).toBe('touch');
    expect(resolveAutoDevice('auto', 1, false)).toBe('touch');
  });
  it('keeps concrete devices', () => {
    for (const d of ['mouse', 'wasd', 'arrows', 'touch'] as Device[]) expect(resolveAutoDevice(d, 1, true)).toBe(d);
  });
});

describe('separateDevices (two humans never share a keyboard)', () => {
  it('moves the other side off a shared keyboard', () => {
    const d: Device[] = ['wasd', 'wasd'];
    separateDevices(d, 0);
    expect(d).toEqual(['wasd', 'arrows']);
    const e: Device[] = ['arrows', 'arrows'];
    separateDevices(e, 1);
    expect(e).toEqual(['wasd', 'arrows']);
  });
  it('lets two touch devices coexist', () => {
    const d: Device[] = ['touch', 'touch'];
    separateDevices(d, 0);
    expect(d).toEqual(['touch', 'touch']);
  });
  it('two tilt sides share one sensor: the other side is displaced to touch', () => {
    const d: Device[] = ['tilt', 'tilt'];
    separateDevices(d, 0);
    expect(d).toEqual(['tilt', 'touch']);
});
  it('leaves distinct devices alone', () => {
    const d: Device[] = ['mouse', 'arrows'];
    separateDevices(d, 1);
    expect(d).toEqual(['mouse', 'arrows']);
  });
});

describe('attachProfileDevice', () => {
  it('concretizes auto per side and separates', () => {
    const d: Device[] = ['arrows', 'arrows'];
    attachProfileDevice(d, 1, 'auto', true);
    expect(d).toEqual(['wasd', 'arrows']);
  });
  it('ignores keyboard devices on touch-only hardware', () => {
    const d: Device[] = ['touch', 'touch'];
    attachProfileDevice(d, 0, 'wasd', false);
    expect(d).toEqual(['touch', 'touch']);
  });
  it('takes touch on touch-only hardware', () => {
    const d: Device[] = ['auto', 'touch'];
    attachProfileDevice(d, 0, 'touch', false);
    expect(d).toEqual(['touch', 'touch']);
  });
});

describe('canAdoptDevice', () => {
  it('rejects fine-input devices on touch-only hardware', () => {
    expect(canAdoptDevice('wasd', false)).toBe(false);
    expect(canAdoptDevice('touch', false)).toBe(true);
    expect(canAdoptDevice('tilt', false)).toBe(true);
    expect(canAdoptDevice('auto', false)).toBe(true);
    expect(canAdoptDevice('mouse', true)).toBe(true);
  });
});

describe('effective device (Anzeige = tatsächliches Gerät)', () => {
  it('denied permission resolves tilt to touch, everything else passes', () => {
    expect(effectiveDevice('tilt', true)).toBe('touch');
    expect(effectiveDevice('tilt', false)).toBe('tilt');
    expect(effectiveDevice('wasd', true)).toBe('wasd');
  });
  it('profile adoption after denial: another profile with stored tilt becomes touch', () => {
    const d: Device[] = ['auto', 'touch'];
    attachProfileDevice(d, 0, 'tilt', false, true);
    expect(d[0]).toBe('touch');
  });
  it('tournament pairing: two tilt players show touch on side 2 (stored assignments untouched)', () => {
    expect(effectivePairing('tilt', 'tilt', false)).toEqual(['tilt', 'touch']);
  });
  it('tournament pairing: a single tilt player keeps it, on either side', () => {
    expect(effectivePairing('tilt', 'wasd', false)).toEqual(['tilt', 'wasd']);
    expect(effectivePairing('wasd', 'tilt', false)).toEqual(['wasd', 'tilt']);
  });
  it('tournament pairing: denied turns both sides to touch', () => {
    expect(effectivePairing('tilt', 'tilt', true)).toEqual(['touch', 'touch']);
  });
});
