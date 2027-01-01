import { describe, expect, it } from 'vitest';
import { distanceTo, pickTarget, placeAt, placeCentre, screenShape, tooClose, type Screen, type Target } from '../../../src/config/touch-layout';

const screen: Screen = { w: 844, h: 390, inset: { l: 47, r: 47, t: 0, b: 21 } };
const place = { h: 'l', v: 'b', x: 100, y: 100, s: 100, o: 100 } as const;

describe('places of the touch controls (#3247)', () => {
  it('counts from its corner and the safe area', () => {
    expect(placeCentre('jump', place, screen)).toEqual({ x: 147, y: 269 });
    expect(placeCentre('jump', { ...place, h: 'r', v: 't' }, screen)).toEqual({ x: 697, y: 100 });
  });

  it('clamps into a smaller screen, with the size counted', () => {
    const small: Screen = { w: 400, h: 300, inset: { l: 0, r: 0, t: 0, b: 0 } };
    expect(placeCentre('jump', { ...place, x: 900, y: 900 }, small)).toEqual({ x: 351, y: 49 });
    expect(placeCentre('jump', { ...place, x: 0, y: 0, s: 160 }, small)).toEqual({ x: 76, y: 224 });
  });

  it('stores a centre as distances to the nearest corner and reads it back', () => {
    for (const [x, y] of [[150, 300], [700, 80]] as const) expect(placeCentre('react', placeAt('react', x, y, 100, 50, screen), screen)).toEqual({ x, y });
    expect(placeAt('react', 700, 80, 100, 50, screen)).toEqual({ h: 'r', v: 't', x: 97, y: 80, s: 100, o: 50 });
  });

  it('calls a screen upright when it is at least as high as wide', () => {
    expect([screenShape(390, 844), screenShape(844, 390), screenShape(500, 500)]).toEqual(['portrait', 'landscape', 'portrait']);
  });
});

describe('hit areas (#3247)', () => {
  const jump: Target<'jump'> = { as: 'jump', shape: 'capsule', box: { left: 0, top: 0, width: 90, height: 90 } };
  it('measures to the circle, not to its box', () => {
    expect(distanceTo(45, 45, jump)).toBe(0);
    expect(distanceTo(0, 0, jump)).toBeCloseTo(Math.hypot(45, 45) - 45);
  });
  it('measures to the arms of the cross: its corners are free', () => {
    const cross = { shape: 'cross' as const, box: { left: 0, top: 0, width: 156, height: 156 } };
    expect(distanceTo(78, 1, cross)).toBe(2);
    expect(distanceTo(10, 10, cross)).toBeGreaterThan(10);
  });
  it('takes the nearest target within 10px, else none', () => {
    const near = { ...jump, as: 'move', box: { left: 104, top: 0, width: 90, height: 90 } };
    expect(pickTarget(99, 45, [jump, near])).toBe('move');
    expect(pickTarget(100, 45, [jump])).toBe('jump');
    expect(pickTarget(101, 45, [jump])).toBeNull();
  });
});

describe('overlap of two controls (#3247)', () => {
  const round = (left: number, top: number, width = 90, height = width) => ({ shape: 'capsule' as const, box: { left, top, width, height } });
  const cross = { shape: 'cross' as const, box: { left: 0, top: 0, width: 156, height: 156 } };
  it('compares circles and pills by their rim, with 2px to spare', () => {
    expect(tooClose(round(0, 0), round(91, 0))).toBe(true);
    expect(tooClose(round(0, 0), round(92, 0))).toBe(false);
    expect(tooClose(round(0, 0), round(70, 70))).toBe(false);   // their boxes overlap, the circles do not
    expect(tooClose(round(0, 0, 170, 84), round(40, 40))).toBe(true);
  });
  it('lets a button stand in a free corner of the cross, not on an arm', () => {
    expect(tooClose(cross, round(112, 112, 48))).toBe(false);
    expect(tooClose(cross, round(54, 140, 48))).toBe(true);
  });
});

describe('a first touch in a corner of the cross (#3247)', () => {
  const cross = { as: 'move', shape: 'cross' as const, box: { left: 0, top: 0, width: 156, height: 156 } };

  it('counts in the whole square and 10px beside it', () => {
    expect(pickTarget(10, 150, [cross])).toBe('move');
    expect(pickTarget(-7, 163, [cross])).toBe('move');
    expect(pickTarget(-8, 164, [cross])).toBeNull();
  });

  it('gives a tap to the control on which it lies, then to the nearest', () => {
    const button = { as: 'crouch', shape: 'capsule' as const, box: { left: 118, top: 118, width: 38, height: 38 } };
    expect(pickTarget(137, 137, [cross, button])).toBe('crouch');
    expect(pickTarget(137, 114, [cross, button])).toBe('crouch');
    expect(pickTarget(145, 80, [cross, button])).toBe('move');
  });
});
