import { describe, expect, it } from 'vitest';
import { isHardwareKey, twoPlayerLock, PHONE_SHORT_SIDE } from '../../../src/ui/device-lock';

const HINT = 'Zu zweit braucht es ein Tablet, eine Tastatur oder einen Controller';

describe('twoPlayerLock (#79)', () => {
  it('smartphone (coarse only, short side < threshold): locked with a hint', () => {
    expect(twoPlayerLock({ coarseOnly: true, shortSide: 375, gamepads: 0 })).toEqual({ locked: true, reason: HINT });
  });
  it('the threshold itself counts as a tablet', () => {
    expect(twoPlayerLock({ coarseOnly: true, shortSide: PHONE_SHORT_SIDE, gamepads: 0 }).locked).toBe(false);
  });
  it('tablet (coarse, short side ≥ threshold): unlocked', () => {
    expect(twoPlayerLock({ coarseOnly: true, shortSide: 768, gamepads: 0 })).toEqual({ locked: false, reason: null });
  });
  it('smartphone with keyboard/mouse (not coarse only): unlocked', () => {
    expect(twoPlayerLock({ coarseOnly: false, shortSide: 375, gamepads: 0 }).locked).toBe(false);
  });
  it('desktop: unlocked', () => {
    expect(twoPlayerLock({ coarseOnly: false, shortSide: 900, gamepads: 0 }).locked).toBe(false);
  });
  it('smartphone with gamepad: unlocked', () => {
    expect(twoPlayerLock({ coarseOnly: true, shortSide: 375, gamepads: 1 })).toEqual({ locked: false, reason: null });
  });
});

describe('isHardwareKey (#3329)', () => {
  it('takes a letter, digit, arrow or space outside a text field', () => {
    const inField = { closest: () => ({}) };
    expect(['KeyA', 'Digit1', 'ArrowLeft', 'Space'].map(code => isHardwareKey({ code, target: null }))).toEqual([true, true, true, true]);
    expect(['', 'Tab', 'Enter', 'Escape'].map(code => isHardwareKey({ code, target: null }))).toEqual([false, false, false, false]);
    expect(isHardwareKey({ code: 'KeyA', target: inField })).toBe(false);
  });
});
