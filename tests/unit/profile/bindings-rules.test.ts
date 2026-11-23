import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS, cloneBindings, type Bindings } from '../../../src/config/bindings';
import { conflictsOf, isReservedButton, isReservedKey, swapBinding, validateBindings } from '../../../src/profile/bindings-rules';

const D = DEFAULT_BINDINGS;

describe('DEFAULT_BINDINGS', () => {
  it('is valid and deep-frozen', () => {
    expect(validateBindings(D)).toBe(true);
    expect(Object.isFrozen(D)).toBe(true);
    expect(Object.isFrozen(D.wasd)).toBe(true);
    expect(Object.isFrozen(D.pad)).toBe(true);
  });
  it('cloneBindings returns an independent mutable copy', () => {
    const c = cloneBindings(D);
    expect(c).toEqual(D);
    c.wasd.left = 'KeyJ';
    expect(D.wasd.left).toBe('KeyA');
  });
});

describe('reserved inputs', () => {
  it('reserves navigation, modifier, function and system keys', () => {
    for (const c of ['Escape', 'Tab', 'Enter', 'NumpadEnter', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'F1', 'F6', 'F12', 'ContextMenu', 'OSLeft', 'OSRight', 'CapsLock']) expect(isReservedKey(c), c).toBe(true);
  });
  it('allows ordinary keys, including Space, arrows and Period', () => {
    for (const c of ['KeyW', 'Space', 'ArrowUp', 'Period', 'Digit1', 'Numpad4', 'F13']) expect(isReservedKey(c), c).toBe(false);
  });
  it('reserves pad buttons 1, 8, 9 and 16 only', () => {
    for (const i of [1, 8, 9, 16]) expect(isReservedButton(i), String(i)).toBe(true);
    for (const i of [0, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15]) expect(isReservedButton(i), String(i)).toBe(false);
  });
});

describe('conflictsOf', () => {
  it('lists every owner of a key in the other keyboard set', () => {
    expect(conflictsOf(D, 'arrows', 'jump', 'KeyW')).toEqual([{ set: 'wasd', action: 'jump' }, { set: 'wasd', action: 'aimUp' }]);
  });
  it('lets a value be shared across play and aim inside one set', () => {
    expect(conflictsOf(D, 'wasd', 'aimUp', 'KeyW')).toEqual([]);
    expect(conflictsOf(D, 'wasd', 'jump', 'KeyW')).toEqual([]);
  });
  it('rejects a repeat inside the play context', () => {
    expect(conflictsOf(D, 'wasd', 'left', 'KeyD')).toEqual([{ set: 'wasd', action: 'right' }]);
    expect(conflictsOf(D, 'wasd', 'jump2', 'KeyW')).toEqual([{ set: 'wasd', action: 'jump' }]);
  });
  it('rejects a repeat inside the aim context', () => {
    expect(conflictsOf(D, 'wasd', 'aimLeft', 'KeyS')).toEqual([{ set: 'wasd', action: 'aimDown' }]);
  });
  it('the trigger collides with both contexts', () => {
    expect(conflictsOf(D, 'wasd', 'trigger', 'KeyD')).toEqual([{ set: 'wasd', action: 'right' }, { set: 'wasd', action: 'aimRight' }]);
    expect(conflictsOf(D, 'wasd', 'left', 'KeyQ')).toEqual([{ set: 'wasd', action: 'trigger' }]);
    expect(conflictsOf(D, 'wasd', 'aimDown', 'KeyQ')).toEqual([{ set: 'wasd', action: 'trigger' }]);
  });
  it('forbids any repeat across the two keyboard sets', () => {
    expect(conflictsOf(D, 'wasd', 'aimDown', 'ArrowLeft')).toEqual([{ set: 'arrows', action: 'left' }, { set: 'arrows', action: 'aimLeft' }]);
    expect(conflictsOf(D, 'arrows', 'trigger', 'Space')).toEqual([{ set: 'wasd', action: 'jump2' }]);
  });
  it('excludes the binding being edited and treats null and free keys as conflict-free', () => {
    expect(conflictsOf(D, 'wasd', 'left', 'KeyA')).toEqual([]);
    expect(conflictsOf(D, 'arrows', 'jump2', null)).toEqual([]);
    expect(conflictsOf(D, 'wasd', 'left', 'KeyJ')).toEqual([]);
  });
  it('keeps the pad table independent of the keyboard sets', () => {
    expect(conflictsOf(D, 'pad', 'jump', 14)).toEqual([{ set: 'pad', action: 'left' }]);
    expect(conflictsOf(D, 'pad', 'trigger', 14)).toEqual([{ set: 'pad', action: 'left' }, { set: 'pad', action: 'aimLeft' }]);
    expect(conflictsOf(D, 'pad', 'jump2', 2)).toEqual([]);
    const withPadZero: Bindings = { ...cloneBindings(D), pad: { ...D.pad, jump: 2 } };
    expect(conflictsOf(withPadZero, 'wasd', 'jump2', 'Space')).toEqual([]);
  });
});

describe('swapBinding', () => {
  it('assigns a free value without touching anything else', () => {
    const r = swapBinding(D, 'wasd', 'jump', 'KeyJ')!;
    expect(r.wasd.jump).toBe('KeyJ');
    expect(r.wasd.aimUp).toBe('KeyW');
    expect(D.wasd.jump).toBe('KeyW');
  });
  it('gives the old value to the single conflicting owner', () => {
    const r = swapBinding(D, 'wasd', 'left', 'KeyD')!;
    expect(r.wasd.left).toBe('KeyD');
    expect(r.wasd.right).toBe('KeyA');
    expect(validateBindings(r)).toBe(true);
  });
  it('swaps the pad table on its own', () => {
    const r = swapBinding(D, 'pad', 'jump', 3)!;
    expect([r.pad.jump, r.pad.trigger]).toEqual([3, 0]);
    expect(r.wasd).toEqual(D.wasd);
  });
  it('clears the optional second jump, but never a required action', () => {
    expect(swapBinding(D, 'wasd', 'jump2', null)!.wasd.jump2).toBeNull();
    expect(swapBinding(D, 'wasd', 'jump', null)).toBeNull();
  });
  it('returns null when the old value is null for a required owner', () => {
    expect(swapBinding(D, 'arrows', 'jump2', 'KeyQ')).toBeNull();
  });
  it('returns null when several conflicts have no valid swap', () => {
    expect(swapBinding(D, 'arrows', 'jump', 'KeyW')).toBeNull();
  });
  it('returns null for a reserved value', () => {
    expect(swapBinding(D, 'wasd', 'left', 'Escape')).toBeNull();
    expect(swapBinding(D, 'pad', 'jump', 9)).toBeNull();
  });
});

describe('validateBindings', () => {
  it('rejects a missing required action, a repeat and a reserved value', () => {
    const a = cloneBindings(D); a.wasd.jump = null;
    const b = cloneBindings(D); b.arrows.left = 'KeyA';
    const c = cloneBindings(D); c.wasd.trigger = 'Tab';
    const d = cloneBindings(D); d.pad.left = 1;
    const e = cloneBindings(D); e.wasd.jump2 = 'KeyD';
    for (const x of [a, b, c, d, e]) expect(validateBindings(x)).toBe(false);
  });
});
