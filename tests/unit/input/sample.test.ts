import { describe, expect, it } from 'vitest';
import { stickAxis } from '../../../src/input/gamepad';
import { sample, sampleSources } from '../../../src/input/sample';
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
  it('quantizes analog input where the simulation consumes it: whole px, 1/1024 axis', () => {
    const inputs = pair();
    inputs[0].dragX = 123.456; inputs[0].axis = 0.123456789; inputs[1].axis = -0.0001;
    const [a, b] = sample(inputs);
    expect(a.dragX).toBe(123); expect(a.axis).toBe(126 / 1024); expect(Object.is(b.axis, 0)).toBe(true);
    const zero = { wasd: pair(), arrows: pair(), mouse: pair(), touch: pair(), tilt: pair(), gamepad: pair() };
    zero.mouse[1].dragX = 77.6; zero.tilt[0].axis = 0.3333;
    const [c, d] = sampleSources(zero);
    expect(d.dragX).toBe(78); expect(c.axis).toBe(341 / 1024);
    expect(sampleSources(zero)[0].dragX).toBeNull();
  });
});

describe('analog source dead zone (what AFK activity builds on)', () => {
  it('reports a drifting stick as exactly neutral and starts from zero past the dead zone', () => {
    expect(stickAxis(0.14)).toBe(0);
    expect(stickAxis(-0.14)).toBe(0);
    expect(stickAxis(0.2)).toBeGreaterThan(0);
    expect(stickAxis(0.2)).toBeLessThan(0.1);
  });
  it('observing frames never touches the shared jump edge', () => {
    const inputs = pair();
    inputs[0].jumpPressed = true; inputs[0].jump = true;
    const frame = sample(inputs);
    void frame[0].axis; void frame[0].jumpPressed;
    expect(inputs[0].jumpPressed).toBe(false);   // consumed once by sample(), by nothing else
  });
});
