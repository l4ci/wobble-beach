import { describe, expect, it, vi } from 'vitest';
import { sample } from '../../../src/input/sample';
import { createGamepad } from '../../../src/input/gamepad';
import { newPlayerInput, type InputHost } from '../../../src/input/types';

interface FakePad { index: number; mapping: string; axes: number[]; buttons: { pressed: boolean }[] }
function pad(index: number, ax = 0, pressed: number[] = []): FakePad {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) }));
  return { index, mapping: 'standard', axes: [ax, 0], buttons };
}

function setup(opts: { bots?: [boolean, boolean]; two?: boolean; phase?: string; menu?: boolean } = {}) {
  let pads: (FakePad | null)[] = [];
  const bots = opts.bots ?? [false, true];
  const pauseGame = vi.fn();
  const menuAction = vi.fn();
  const host = {
    env: { devs: ['auto', 'auto'], isBot: (i: number) => bots[i], twoHumans: () => opts.two ?? false },
    menuOpen: () => opts.menu ?? false,
    phase: () => opts.phase ?? 'play',
    pauseGame,
    menuAction,
  } as unknown as InputHost;
  const inputs: [ReturnType<typeof newPlayerInput>, ReturnType<typeof newPlayerInput>] = [newPlayerInput(), newPlayerInput()];
  const onActive = vi.fn();
  const g = createGamepad({ host, inputs }, () => pads as unknown as Gamepad[], onActive);
  return { g, inputs, host, pauseGame, menuAction, onActive, set(p: (FakePad | null)[]) { pads = p; g.poll(); } };
}

describe('gamepad adapter', () => {
  it('d-pad down in menu emits down', () => {
    const t = setup({ menu: true });
    t.set([pad(0, 0, [13])]);
    expect(t.menuAction.mock.calls).toEqual([['down']]);
    expect(t.inputs[0].axis).toBe(0);
  });
  it('stick inside the deadzone yields no movement', () => {
    const t = setup(); t.set([pad(0, 0.1)]);
    expect(t.inputs[0].axis).toBe(0);
  });
  it('stick beyond the deadzone moves, full deflection = ±1', () => {
    const t = setup(); t.set([pad(0, 1)]);
    expect(t.inputs[0].axis).toBe(1);
    t.set([pad(0, -1)]);
    expect(t.inputs[0].axis).toBe(-1);
    t.set([pad(0, 0.5)]);
    expect(t.inputs[0].axis).toBeGreaterThan(0);
    expect(t.inputs[0].axis).toBeLessThan(1);
  });
  it('d-pad left/right moves at full speed', () => {
    const t = setup(); t.set([pad(0, 0, [15])]);
    expect(t.inputs[0].axis).toBe(1);
    t.set([pad(0, 0, [14])]);
    expect(t.inputs[0].axis).toBe(-1);
  });
  it('action button jumps once per press (edge) and holds jump', () => {
    const t = setup(); t.set([pad(0, 0, [0])]);
    expect(t.inputs[0].jump).toBe(true);
    expect(t.inputs[0].jumpPressed).toBe(true);
    t.inputs[0].jumpPressed = false;
    t.set([pad(0, 0, [0])]);
    expect(t.inputs[0].jumpPressed).toBe(false);
    t.set([pad(0, 0, [])]);
    expect(t.inputs[0].jump).toBe(false);
  });
  it('one pad drives the human side, not the bot side', () => {
    const t = setup({ bots: [true, false] }); t.set([pad(0, 1)]);
    expect(t.g.has(0)).toBe(false);
    expect(t.g.has(1)).toBe(true);
    expect(t.inputs[1].axis).toBe(1);
    expect(t.inputs[0].axis).toBe(0);
  });
  it('two pads drive side 0 and 1 in connection order', () => {
    const t = setup({ bots: [false, false], two: true });
    t.set([null, pad(1, 1)]);
    t.set([pad(0, -1), pad(1, 1)]);
    expect(t.inputs[0].axis).toBe(1);    // pad 1 connected first -> side 0
    expect(t.inputs[1].axis).toBe(-1);
  });
  it('keeps the surviving physical pad on its side after a disconnect and a selection change', () => {
    const t = setup({ bots: [false, false], two: true });
    t.host.env.devs = ['gamepad', 'gamepad'];
    t.set([pad(0, -1), pad(1, 1)]);
    t.set([null, pad(1, 1)]);
    expect(t.g.has(0)).toBe(false);
    expect(t.g.has(1)).toBe(true);
    expect(t.inputs[0].axis).toBe(0);
    expect(t.inputs[1].axis).toBe(1);
    expect(t.pauseGame).toHaveBeenCalledTimes(1);
    t.host.env.devs = ['mouse', 'gamepad'];
    t.set([pad(0, -1), pad(1, 1)]);
    expect(t.inputs[1].axis).toBe(1);
    t.host.env.devs = ['gamepad', 'gamepad'];
    t.set([pad(0, -1), pad(1, 1)]);
    expect(t.inputs[0].axis).toBe(-1);
    expect(t.inputs[1].axis).toBe(1);
  });
  it('a pad leaves the other human side untouched', () => {
    const t = setup({ bots: [false, false], two: true });
    t.set([pad(0, 1)]);
    expect(t.g.has(0)).toBe(true);
    expect(t.g.has(1)).toBe(false);
  });
  it('disconnect releases the side, pauses a running game', () => {
    const t = setup(); t.set([pad(0, 1, [0])]);
    t.set([null]);
    expect(t.g.has(0)).toBe(false);
    expect(t.inputs[0].axis).toBe(0);
    expect(t.inputs[0].jump).toBe(false);
    expect(t.pauseGame).toHaveBeenCalledTimes(1);
  });
  it('disconnect does not pause in menu or outside play phases', () => {
    const a = setup({ menu: true }); a.set([pad(0)]); a.set([null]);
    expect(a.pauseGame).not.toHaveBeenCalled();
    const b = setup({ phase: 'over' }); b.set([pad(0)]); b.set([null]);
    expect(b.pauseGame).not.toHaveBeenCalled();
  });
  it('reports active changes for the control hint', () => {
    const t = setup(); t.set([pad(0)]); t.set([pad(0)]); t.set([null]);
    expect(t.onActive.mock.calls).toEqual([[true], [false]]);
  });
  it('assigns connected pads only to sides explicitly using gamepad in two-player mode', () => {
    const t = setup({ bots: [false, false], two: true });
    t.host.env.devs = ['wasd', 'gamepad'];
    t.set([pad(0, 1), pad(1, -1)]);
    expect(t.g.has(0)).toBe(false);
    expect(t.g.has(1)).toBe(true);
    expect(t.inputs[0].axis).toBe(0);
    expect(t.inputs[1].axis).toBe(1);
  });

});

it('260 preserves a complete observed gamepad tap until the runner consumes one sample', () => {
  const t = setup(); t.set([pad(0)]);
  t.set([pad(0, 0, [0])]); t.set([pad(0)]);
  for (let n = 0; n < 10; n++) t.g.poll();
  expect(sample(t.inputs)[0]).toMatchObject({ jump: false, jumpPressed: true });
  expect(sample(t.inputs)[0].jumpPressed).toBe(false);
});
