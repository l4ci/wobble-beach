import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import type { TeamControl, TeamSeats } from '../../../src/config/team';
import { createTeamInput } from '../../../src/input/team';
import { flagsOf, IDLE } from '../../../src/sim/input-frame';

const pad = (index: number, down: number[] = [], axes = [0, 0]): Gamepad => ({ index, axes, connected: true, mapping: 'standard', buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), touched: false, value: 0 })) }) as unknown as Gamepad;
function table(seats: (TeamControl | null)[], moves = true, bindings = DEFAULT_BINDINGS) {
  let pads: (Gamepad | null)[] = [], lost = 0, on = true;
  const line = seats as unknown as TeamSeats;
  const input = createTeamInput({ seats: () => on ? line : null, moves: () => moves, bindings: () => bindings, pads: () => pads, padLost: () => { lost++; } });
  const touch = { ...IDLE, axis: 0.5, jump: true };
  return { input, sample: () => input.sample([touch, IDLE]), setPads: (...p: (Gamepad | null)[]) => { pads = p; }, lost: () => lost, off: () => { on = false; } };
}

const named = (id: string, index: number, x: number): Gamepad => ({ ...pad(index, [], [x, 0]), id });
/** The stick of the first and of the last place after one tick. */
const axes = (t: ReturnType<typeof table>): unknown[] => { const f = t.sample(); return [f[0].axis, f[3]?.axis]; };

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
  it('jumps and never crouches with a second jump key on S in a match without the moves (#3338)', () => {
    const t = table(['wasd', null, null, null], false, { ...DEFAULT_BINDINGS, wasd: { ...DEFAULT_BINDINGS.wasd, jump2: 'KeyS' } });
    t.input.key('KeyS', true);
    expect([t.sample()[0], t.sample()[0]].map(flagsOf)).toEqual([12, 4]);
    t.input.key('KeyS', false);
    expect(flagsOf(t.sample()[0])).toBe(0);
  });
  it('knows no key, stick or button of the moves in a match without them (#3338)', () => {
    const t = table([null, 'arrows', 'pad1', null], false);
    expect(t.input.key('ArrowDown', true)).toBe(false);
    t.setPads(pad(0, [2, 13], [0, 1]));
    const f = t.sample();
    expect([f[1], f[2]]).toEqual([IDLE, IDLE].map(i => ({ ...i, axis: 0 })));
  });
  it('gives the touch frame to the place of the person who touches', () => {
    expect(table([null, null, null, 'touch']).sample()[3]).toMatchObject({ axis: 0.5, jump: true });
    expect(table(['wasd', null, null, null]).sample()[0].jump).toBe(false);
  });
  it('reads each gamepad by its slot in the browser and keeps it when another one goes', () => {
    const t = table(['pad2', null, null, 'pad3']);
    t.setPads(null, pad(1, [], [-1, 0]), pad(2, [], [1, 0]));
    let f = t.sample(); expect([f[0].axis, f[3]?.axis]).toEqual([-1, 1]);
    t.setPads(null, null, pad(2, [], [1, 0]));
    f = t.sample(); expect([f[0].axis, f[3]?.axis]).toEqual([0, 1]);
    expect(t.lost()).toBe(1);
    t.sample(); expect(t.lost()).toBe(1);
    t.setPads(null, pad(1, [], [-1, 0]), pad(2)); expect(t.sample()[0].axis).toBe(-1);
  });
  it('gives nobody the gamepad of another person when one is gone before the first tick', () => {
    const t = table(['pad1', null, null, 'pad2']);
    t.setPads(null, named('B', 1, 1));
    expect(axes(t)).toEqual([0, 1]);
    expect(t.lost()).toBe(1);
  });
  it('finds a gamepad again that comes back in another slot, also in a rematch', () => {
    const t = table(['pad1', null, null, 'pad2']);
    t.setPads(named('A', 0, -1), named('B', 1, 1)); expect(axes(t)).toEqual([-1, 1]);
    t.setPads(); expect(axes(t)).toEqual([0, 0]);
    t.setPads(named('B', 0, 1)); expect(axes(t)).toEqual([0, 1]);
    t.setPads(named('B', 0, 1), named('A', 1, -1)); expect(axes(t)).toEqual([-1, 1]);
    t.input.clear(); expect(axes(t)).toEqual([-1, 1]);
  });
  it('does not take a gamepad of another model in the slot of a lost one', () => {
    const t = table(['pad1', null, null, null]);
    t.setPads(named('A', 0, -1)); axes(t);
    t.setPads(named('C', 0, 1)); expect(axes(t)[0]).toBe(0);
    expect(t.lost()).toBe(1);
  });
  it('waits for both when two gamepads of one model are gone, because it cannot tell which one is back', () => {
    const t = table(['pad1', null, null, 'pad2']);
    t.setPads(named('A', 0, -1), named('A', 1, 1)); axes(t);
    t.setPads(); axes(t);
    t.setPads(named('A', 0, 1)); expect(axes(t)).toEqual([0, 0]);
    t.setPads(named('A', 0, -1), named('A', 1, 1)); expect(axes(t)).toEqual([-1, 1]);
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
