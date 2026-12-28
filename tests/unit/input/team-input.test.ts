import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import type { TeamControl, TeamSeats } from '../../../src/config/team';
import { createTeamInput } from '../../../src/input/team';
import { IDLE } from '../../../src/sim/input-frame';

const pad = (index: number, down: number[] = [], axes = [0, 0]): Gamepad => ({ index, axes, connected: true, mapping: 'standard', buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), touched: false, value: 0 })) }) as unknown as Gamepad;
function table(seats: (TeamControl | null)[]) {
  let pads: (Gamepad | null)[] = [], lost = 0, on = true;
  const line = seats as unknown as TeamSeats;
  const input = createTeamInput({ seats: () => on ? line : null, bindings: () => DEFAULT_BINDINGS, pads: () => pads, padLost: () => { lost++; } });
  const touch = { ...IDLE, axis: 0.5, jump: true };
  return { input, sample: () => input.sample([touch, IDLE]), setPads: (...p: (Gamepad | null)[]) => { pads = p; }, lost: () => lost, off: () => { on = false; } };
}

describe('the input of four places (#3000)', () => {
  it('gives each key set to the place of its person, and nothing to the bots', () => {
    const t = table(['wasd', null, 'arrows', null]);
    t.input.key('KeyA', true); t.input.key('ArrowRight', true);
    const f = t.sample();
    expect(f.map(x => [x.left, x.right])).toEqual([[true, false], [false, false], [false, true], [false, false]]);
  });
  it('reports a jump press for one tick and the held key for longer', () => {
    const t = table(['wasd', null, null, null]);
    t.input.key('KeyW', true);
    expect([t.sample()[0], t.sample()[0]].map(x => [x.jump, x.jumpPressed])).toEqual([[true, true], [true, false]]);
    t.input.key('KeyW', false);
    expect(t.sample()[0].jump).toBe(false);
  });
  it('counts a press that ends before the tick', () => {
    const t = table(['wasd', null, null, null]);
    t.input.key('KeyW', true); t.input.key('KeyW', false);
    expect(t.sample()[0].jumpPressed).toBe(true);
  });
  it('crouches with the down key, and dives with a second press', () => {
    const t = table([null, 'arrows', null, null]);
    t.input.key('ArrowDown', true);
    expect(t.sample()[1]).toMatchObject({ crouch: true });
    expect(t.sample()[1].dive).toBeUndefined();
    t.input.key('ArrowDown', false); t.input.key('ArrowDown', true);
    expect(t.sample()[1]).toMatchObject({ crouch: true, dive: true });
    expect(t.sample()[1].dive).toBeUndefined();
  });
  it('gives the touch frame to the place of the person who touches', () => {
    expect(table([null, null, null, 'touch']).sample()[3]).toMatchObject({ axis: 0.5, jump: true });
    expect(table(['wasd', null, null, null]).sample()[0].jump).toBe(false);
  });
  it('counts gamepads in the order of the browser and keeps them when another one goes', () => {
    const t = table(['pad1', null, null, 'pad2']);
    t.setPads(null, pad(1, [], [-1, 0]), pad(2, [], [1, 0]));
    let f = t.sample(); expect([f[0].axis, f[3]?.axis]).toEqual([-1, 1]);
    t.setPads(null, null, pad(2, [], [1, 0]));
    f = t.sample(); expect([f[0].axis, f[3]?.axis]).toEqual([0, 1]);
    expect(t.lost()).toBe(1);
    t.sample(); expect(t.lost()).toBe(1);
    t.setPads(null, pad(1, [], [-1, 0]), pad(2)); expect(t.sample()[0].axis).toBe(-1);
  });
  it('does not jump with a button that was held since the menu', () => {
    const t = table(['pad1', null, null, null]);
    t.setPads(pad(0, [0])); expect(t.sample()[0]).toMatchObject({ jump: false, jumpPressed: false });
    t.setPads(pad(0)); t.sample();
    t.setPads(pad(0, [0])); expect(t.sample()[0]).toMatchObject({ jump: true, jumpPressed: true });
  });
  it('lets go of everything when it is cleared', () => { const t = table(['wasd', null, null, null]); t.input.key('KeyA', true); t.input.clear(); expect(t.sample()[0].left).toBe(false); });
  it('leaves other matches alone', () => { const t = table(['wasd', null, null, null]); t.off(); expect(t.sample()).toHaveLength(2); expect(t.input.key('KeyW', true)).toBe(false); });
});
