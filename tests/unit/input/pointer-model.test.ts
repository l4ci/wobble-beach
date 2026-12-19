import { describe, expect, it } from 'vitest';
import { jumpAfterPointerRelease, mouseDragMoved, mouseTapJump, pauseAfterPointerUnlock, pointerPress, pointerReactionEnd, reactionAim, stickTapJump } from '../../../src/input/pointer-model';
import type { DeviceEnv } from '../../../src/input/devices';
import { mkSide } from '../../../src/input/types';

function env(devs: DeviceEnv['devs'] = ['touch', 'touch'], two = false): DeviceEnv {
  return { devs, twoHumans: () => two, isBot: i => !two && i === 1 };
}
const touch = { pointerType: 'touch', button: 0 };
const mouse = { pointerType: 'mouse', button: 0 };

describe('pointer press routing', () => {
  it('routes solo stick input anywhere; another finger cannot take over or jump', () => {
    const sides = [mkSide(), mkSide()];
    for (const left of [true, false]) {
      expect(pointerPress(env(), sides, touch, left, false, 'stick')).toEqual({ kind: 'stick', side: 0 });
    }
    sides[0].stickId = 1;
    expect(pointerPress(env(), sides, touch, false, false, 'stick')).toEqual({ kind: 'ignore' });
    expect(sides[0].stickId).toBe(1);
  });

  it('keeps the solo button layout left stick and right jump, with an occupied left stick ignored', () => {
    const sides = [mkSide(), mkSide()];
    expect(pointerPress(env(), sides, touch, true, false, 'button')).toEqual({ kind: 'stick', side: 0 });
    sides[0].stickId = 1;
    expect(pointerPress(env(), sides, touch, true, false, 'button')).toEqual({ kind: 'ignore' });
    expect(pointerPress(env(), sides, touch, false, false, 'button')).toEqual({ kind: 'touch-jump', side: 0 });
  });

  it.each([true, false])('co-op half %s owns its stick and subsequent fingers jump on that side', left => {
    const sides = [mkSide(), mkSide()], side = left ? 0 : 1;
    expect(pointerPress(env(undefined, true), sides, touch, left, false, 'stick')).toEqual({ kind: 'stick', side });
    sides[side].stickId = 23;
    expect(pointerPress(env(undefined, true), sides, touch, left, false, 'stick')).toEqual({ kind: 'touch-jump', side });
    expect(sides[1 - side].stickId).toBeNull();
  });

  it('respects device ownership, including tilt before touch and pen as touch', () => {
    const sides = [mkSide(), mkSide()];
    expect(pointerPress(env(['wasd', 'arrows'], true), sides, touch, true, false, 'stick')).toEqual({ kind: 'ignore' });
    expect(pointerPress(env(['touch', 'tilt'], true), sides, touch, false, false, 'stick')).toEqual({ kind: 'tilt-jump', side: 1 });
    expect(pointerPress(env(['tilt', 'arrows']), sides, touch, false, false, 'stick')).toEqual({ kind: 'tilt-jump', side: 0 });
    expect(pointerPress(env(), sides, { ...touch, pointerType: 'pen' }, true, false, 'stick')).toEqual({ kind: 'stick', side: 0 });
  });

  it('mouse requests capture via fallback drag, jumps while captured, and reserves right click for reactions', () => {
    const sides = [mkSide(), mkSide()], devices = env(['touch', 'mouse'], true);
    expect(pointerPress(devices, sides, mouse, true, false, 'stick')).toEqual({ kind: 'mouse-drag', side: 1 });
    expect(pointerPress(devices, sides, mouse, true, true, 'stick')).toEqual({ kind: 'mouse-jump', side: 1 });
    for (const locked of [true, false]) {
      expect(pointerPress(devices, sides, { ...mouse, button: 2 }, true, locked, 'stick')).toEqual({ kind: 'reaction', side: 1 });
    }
    expect(pointerPress(env(), sides, mouse, true, false, 'stick')).toEqual({ kind: 'ignore' });
  });
});

describe('tap versus drag boundaries', () => {
  it('mouse movement uses radial distance strictly above 8 px and stays moved on returning', () => {
    const side = { moved: false, downX: 10, downY: 20 };
    expect(mouseDragMoved(side, 18, 20)).toBe(false);
    expect(mouseDragMoved(side, 18.01, 20)).toBe(true);
    expect(mouseDragMoved(side, 16, 26)).toBe(true);
    expect(mouseDragMoved({ ...side, moved: true }, 10, 20)).toBe(true);
    expect(side.moved).toBe(false);
  });

  it('only an unmoved left pointerup below 200 ms without an open reaction jumps', () => {
    const side = { moved: false, downT: 100 }, up = { type: 'pointerup', button: 0 };
    expect(mouseTapJump(side, up, 299.9, -1)).toBe(true);
    expect(mouseTapJump(side, up, 300, -1)).toBe(false);
    expect(mouseTapJump({ ...side, moved: true }, up, 110, -1)).toBe(false);
    expect(mouseTapJump(side, { ...up, type: 'pointercancel' }, 110, -1)).toBe(false);
    expect(mouseTapJump(side, { ...up, button: 2 }, 110, -1)).toBe(false);
    expect(mouseTapJump(side, up, 110, 0)).toBe(false);
  });

  it('co-op stick taps use the separate strict 180 ms threshold', () => {
    const side = { moved: false, downT: 100 }, up = { type: 'pointerup' };
    expect(stickTapJump(side, up, true, 279.9)).toBe(true);
    expect(stickTapJump(side, up, true, 280)).toBe(false);
    expect(stickTapJump(side, up, false, 110)).toBe(false);
    expect(stickTapJump({ ...side, moved: true }, up, true, 110)).toBe(false);
  });

  it('a cancelled co-op stick contact never counts as a tap (#2650)', () => {
    const side = { moved: false, downT: 100 }, cancel = { type: 'pointercancel' };
    expect(stickTapJump(side, cancel, true, 200)).toBe(false);
    expect(stickTapJump(side, cancel, true, 279.9)).toBe(false);
    expect(stickTapJump(side, cancel, true, 280)).toBe(false);
    expect(stickTapJump({ ...side, moved: true }, cancel, true, 200)).toBe(false);
    expect(stickTapJump(side, cancel, false, 200)).toBe(false);
    expect(stickTapJump(side, { type: 'pointerup' }, true, 200)).toBe(true);
  });
});

describe('pointer release decisions', () => {
  it('releasing the last extra finger restores stick-held jump, without mutating ownership', () => {
    const extra = new Set<number | string>([7, 8]);
    expect(jumpAfterPointerRelease(extra, 7, false)).toBeNull();
    expect(jumpAfterPointerRelease(extra, 99, false)).toBeNull();
    expect([...extra]).toEqual([7, 8]);
    expect(jumpAfterPointerRelease(new Set([7]), 7, true)).toBe(true);
    expect(jumpAfterPointerRelease(new Set([7]), 7, false)).toBe(false);
    expect(jumpAfterPointerRelease(new Set([7, 'lock']), 7, false)).toBeNull();
  });

  it('only mouse right release or mouse cancel ends the reaction', () => {
    expect(pointerReactionEnd({ ...mouse, type: 'pointerup', button: 2 })).toBe('release');
    expect(pointerReactionEnd({ ...mouse, type: 'pointercancel' })).toBe('cancel');
    expect(pointerReactionEnd({ ...mouse, type: 'pointerup' })).toBeNull();
    expect(pointerReactionEnd({ ...touch, type: 'pointercancel', button: 2 })).toBeNull();
  });

  it('pointer unlock pauses only active match phases outside menus', () => {
    for (const phase of ['countdown', 'serve', 'play', 'point', 'setend']) {
      expect(pauseAfterPointerUnlock(false, phase)).toBe(true);
      expect(pauseAfterPointerUnlock(true, phase)).toBe(false);
    }
    for (const phase of ['menu', 'over', 'tourney']) expect(pauseAfterPointerUnlock(false, phase)).toBe(false);
  });

  it('reaction aim keeps short vectors and clamps long vectors to unit length', () => {
    expect(reactionAim(0, 0)).toEqual({ x: 0, y: 0 });
    expect(reactionAim(0.3, -0.4)).toEqual({ x: 0.3, y: -0.4 });
    expect(reactionAim(3, -4)).toEqual({ x: 0.6, y: -0.8 });
  });
});
