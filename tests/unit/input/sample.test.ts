import { describe, expect, it } from 'vitest';
import { sample } from '../../../src/input/sample';
import { newPlayerInput, type PlayerInput } from '../../../src/input/types';

const pair = (): [PlayerInput, PlayerInput] => [newPlayerInput(), newPlayerInput()];

describe('sample', () => {
  it('reports a jump press once: true, then false', () => {
    const inputs = pair();
    inputs[0].jumpPressed = true; inputs[0].jump = true;
    expect(sample(inputs)[0].jumpPressed).toBe(true);
    expect(sample(inputs)[0].jumpPressed).toBe(false);
    expect(inputs[0].jump).toBe(true);   // Halten ist keine Flanke
  });
  it('keeps the sides apart', () => {
    const inputs = pair();
    inputs[1].jumpPressed = true;
    const [a, b] = sample(inputs);
    expect([a.jumpPressed, b.jumpPressed]).toEqual([false, true]);
  });
  it('returns frozen copies a later key event cannot change', () => {
    const inputs = pair();
    inputs[0].axis = 0.5;
    const frame = sample(inputs);
    inputs[0].axis = -1; inputs[0].jumpPressed = true;
    expect(frame[0].axis).toBe(0.5);
    expect(frame[0].jumpPressed).toBe(false);
    expect(Object.isFrozen(frame[0])).toBe(true);
    expect(Object.isFrozen(frame[1])).toBe(true);
  });
  it('a frame survives the channel #95 sends it over', () => {
    const inputs = pair();
    inputs[0].dragX = 123.5; inputs[1].left = true;
    const frame = sample(inputs);
    expect(JSON.parse(JSON.stringify(frame))).toStrictEqual(frame);
  });
});
