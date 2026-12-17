import { describe, expect, it, vi } from 'vitest';
import { createGamepad } from '../../../src/input/gamepad';
import { newReactionIntent, newSourceInputs, type InputHost } from '../../../src/input/types';
import { DEFAULT_BINDINGS, cloneBindings } from '../../../src/config/bindings';

/** A returned pad gets its side back (#2573): a local two-player match, both sides on pads, one or both pads drop. */
interface IdPad { index: number; id: string; mapping: string; axes: number[]; buttons: { pressed: boolean }[] }
const idPad = (index: number, id: string): IdPad => ({ index, id, mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) });

function setup(opts: { saved?: [string, string]; mode?: string } = {}) {
  let pads: (IdPad | null)[] = [];
  let phase = 'play', menu = false;
  const pauseGame = vi.fn(() => { phase = 'paused'; menu = true; });
  const host = {
    env: { devs: ['gamepad', 'gamepad'], isBot: () => false, twoHumans: () => true },
    menuOpen: () => menu, phase: () => phase, mode: () => opts.mode ?? '2p',
    padClaims: () => opts.saved, pauseGame, menuAction: vi.fn(), padPress: vi.fn(),
    bindings: () => cloneBindings(DEFAULT_BINDINGS),
  } as unknown as InputHost;
  const sources = newSourceInputs();
  const onLost = vi.fn();
  const g = createGamepad({ host, sources, reactions: [newReactionIntent(), newReactionIntent()] }, () => pads as unknown as Gamepad[], undefined, onLost);
  const t = {
    g, pauseGame, onLost, inputs: sources.gamepad,
    set(p: (IdPad | null)[]) { pads = p; g.poll(); },
    resume() { phase = 'play'; menu = false; g.poll(); },
    /** The pad index that steers `side`: the one pad whose stick moves that side's input (null: none). Needs the menu closed, so it checks the steering through `has` and state. */
    sides: () => g.state().sides,
  };
  return t;
}
const A = 'Pad A', B = 'Pad B', C = 'Pad C';

/** Two claimed pads: A on the left (index 0), B on the right (index 1). */
function claimed(opts: { saved?: [string, string] } = {}) {
  const t = setup(opts);
  const pads = [idPad(0, A), idPad(1, B)];
  t.set(pads);
  t.g.assign(0, 0);
  t.set(pads);
  return t;
}

describe('a returned pad gets its side back (#2573)', () => {
  it('the same model returns with a new index: it steers its former side, the match stays paused', () => {
    const t = claimed();
    t.set([idPad(0, A)]);
    expect(t.pauseGame).toHaveBeenCalledTimes(1);
    expect(t.g.lost()).toEqual([null, 'missing']);
    t.set([idPad(0, A), idPad(2, B)]);
    expect(t.g.lost()).toEqual([null, 'back']);
    expect(t.g.state().sides).toEqual([A, B]);
    expect(t.pauseGame).toHaveBeenCalledTimes(1);
    t.resume();
    expect(t.g.lost()).toEqual([null, null]);
    expect(t.g.state().sides).toEqual([A, B]);
  });
  it('the left pad drops and returns: it takes the left side again', () => {
    const t = claimed();
    t.set([idPad(1, B)]);
    expect(t.g.lost()).toEqual(['missing', null]);
    t.set([idPad(1, B), idPad(0, A)]);
    expect(t.g.lost()).toEqual(['back', null]);
    expect(t.g.state().sides).toEqual([A, B]);
  });
  it('a pad of another model that connects during the pause takes no side', () => {
    const t = claimed();
    t.set([idPad(0, A)]);
    t.set([idPad(0, A), idPad(1, C)]);
    expect(t.g.lost()).toEqual([null, 'missing']);
    expect(t.g.state().sides).toEqual([A, null]);
    expect(t.g.has(1)).toBe(false);
    t.set([idPad(0, A), idPad(1, C), idPad(2, B)]);
    expect(t.g.state().sides).toEqual([A, B]);
    expect(t.g.lost()).toEqual([null, 'back']);
  });
  it('the browser reuses the old index for another model: the old claim does not give it the side', () => {
    const t = claimed();
    t.set([idPad(0, A)]);
    t.set([idPad(0, A), idPad(1, C)]);
    expect(t.g.state().sides).toEqual([A, null]);
  });
  it('both claimed pads drop and return in the other order: each model finds its own side', () => {
    const t = claimed();
    t.set([idPad(0, A)]);
    t.set([]);
    expect(t.g.lost()).toEqual(['missing', 'missing']);
    t.set([idPad(5, B)]);
    expect(t.g.state().sides).toEqual([null, B]);
    expect(t.g.lost()).toEqual(['missing', 'back']);
    t.set([idPad(5, B), idPad(4, A)]);
    expect(t.g.state().sides).toEqual([A, B]);
    expect(t.g.lost()).toEqual(['back', 'back']);
    expect(t.pauseGame).toHaveBeenCalledTimes(1);
  });
  it('two pads of one model: the one that drops and returns gets its side, the other keeps its own', () => {
    const t = setup();
    t.set([idPad(0, A), idPad(1, A)]);
    t.g.assign(1, 0);   // pad 0 on the right, pad 1 on the left
    t.set([idPad(0, A), idPad(1, A)]);
    t.set([idPad(0, A)]);
    expect(t.g.lost()).toEqual(['missing', null]);
    t.set([idPad(0, A), idPad(3, A)]);
    expect(t.g.lost()).toEqual(['back', null]);
    expect(t.g.state().sides).toEqual([A, A]);
    t.resume();
    // The pad on the right is still index 0: a stick push on pad 0 steers side 1.
    const pads = [idPad(0, A), idPad(3, A)];
    pads[0].axes = [1, 0];
    t.set(pads);
    expect([t.inputs[0].axis, t.inputs[1].axis]).toEqual([0, 1]);
  });
  it('two pads of one model that both drop: nothing is restored, the pause screen says it cannot tell', () => {
    const t = setup();
    t.set([idPad(0, A), idPad(1, A)]);
    t.g.assign(0, 0);
    t.set([idPad(0, A), idPad(1, A)]);
    t.set([]);
    expect(t.g.lost()).toEqual(['missing', 'missing']);
    t.set([idPad(2, A)]);
    expect(t.g.lost()).toEqual(['unsure', 'unsure']);
    expect(t.g.state().sides).toEqual([null, null]);
    t.set([idPad(2, A), idPad(3, A)]);
    expect(t.g.lost()).toEqual(['unsure', 'unsure']);
    expect(t.g.state().sides).toEqual([null, null]);
    expect(t.pauseGame).toHaveBeenCalledTimes(1);
  });
  it('the same model connects twice while one side is lost: nothing is restored', () => {
    const t = claimed();
    t.set([idPad(0, A)]);
    t.set([idPad(0, A), idPad(2, B), idPad(3, B)]);
    expect(t.g.lost()).toEqual([null, 'unsure']);
    expect(t.g.state().sides).toEqual([A, null]);
    t.set([idPad(0, A), idPad(3, B)]);   // one of them leaves again: the doubt ends
    expect(t.g.lost()).toEqual([null, 'back']);
    expect(t.g.state().sides).toEqual([A, B]);
  });
  it('the surviving pad is never taken for the lost side, also when it has the same model', () => {
    const t = setup();
    t.set([idPad(0, A), idPad(1, A)]);
    t.g.assign(0, 0);
    t.set([idPad(0, A), idPad(1, A)]);
    t.set([idPad(0, A)]);
    expect(t.g.state().sides).toEqual([A, null]);
    expect(t.g.lost()).toEqual([null, 'missing']);
  });
  it('a restored pad that drops again is lost again', () => {
    const t = claimed();
    t.set([idPad(0, A)]);
    t.set([idPad(0, A), idPad(2, B)]);
    t.set([idPad(0, A)]);
    expect(t.g.lost()).toEqual([null, 'missing']);
    expect(t.pauseGame).toHaveBeenCalledTimes(1);   // the match is already paused
  });
  it('a saved claim restores by model name too, and a pad of another model still takes nothing', () => {
    const t = claimed({ saved: [A, B] });
    t.set([idPad(0, A)]);
    t.set([idPad(0, A), idPad(1, C)]);
    expect(t.g.state().sides).toEqual([A, null]);
    t.set([idPad(0, A), idPad(1, C), idPad(2, B)]);
    expect(t.g.state().sides).toEqual([A, B]);
  });
  it('after resume the loss is forgotten: a new pad takes the free side as before', () => {
    const t = claimed();
    t.set([idPad(0, A)]);
    t.resume();
    expect(t.g.lost()).toEqual([null, null]);
    t.set([idPad(0, A), idPad(1, C)]);
    expect(t.g.state().sides).toEqual([A, C]);
  });
  it('notifies once per change of the loss', () => {
    const t = claimed();
    t.set([idPad(0, A)]);
    t.set([idPad(0, A)]);
    expect(t.onLost).toHaveBeenCalledTimes(1);
    t.set([idPad(0, A), idPad(2, B)]);
    expect(t.onLost).toHaveBeenCalledTimes(2);
    t.resume();
    expect(t.onLost).toHaveBeenCalledTimes(3);
  });
  it('an online match records nothing', () => {
    const online = setup({ mode: 'online' });
    online.set([idPad(0, A), idPad(1, B)]);
    online.set([idPad(0, A)]);
    expect(online.g.lost()).toEqual([null, null]);
  });
});
