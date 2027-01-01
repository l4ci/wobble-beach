import { afterEach, describe, expect, it, vi } from 'vitest';
import { sample } from '../../../src/input/sample';
import { createGamepad } from '../../../src/input/gamepad';
import { newReactionIntent, newSourceInputs, type InputHost } from '../../../src/input/types';
import { DEFAULT_BINDINGS, cloneBindings, type Bindings } from '../../../src/config/bindings';

afterEach(() => vi.useRealTimers());

interface FakePad { index: number; mapping: string; axes: number[]; buttons: { pressed: boolean }[] }
function pad(index: number, ax = 0, pressed: number[] = []): FakePad {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) }));
  return { index, mapping: 'standard', axes: [ax, 0], buttons };
}

function setup(opts: { bots?: [boolean, boolean]; two?: boolean; phase?: string; menu?: boolean; bindings?: Bindings } = {}) {
  let pads: (FakePad | null)[] = [];
  const bots = opts.bots ?? [false, true];
  const pauseGame = vi.fn();
  const menuAction = vi.fn();
  const padPress = vi.fn();
  const host = {
    env: { devs: ['auto', 'auto'], isBot: (i: number) => bots[i], twoHumans: () => opts.two ?? false },
    menuOpen: () => opts.menu ?? false,
    phase: () => opts.phase ?? 'play',
    mode: () => 'bot',
    pauseGame,
    menuAction,
    padPress,
    bindings: () => bindings,
  } as unknown as InputHost;
  const bindings = opts.bindings ?? cloneBindings(DEFAULT_BINDINGS);
  const sources = newSourceInputs(), inputs = sources.gamepad;
  const reactions: [ReturnType<typeof newReactionIntent>, ReturnType<typeof newReactionIntent>] = [newReactionIntent(), newReactionIntent()];
  const onActive = vi.fn();
  const g = createGamepad({ host, sources, reactions }, () => pads as unknown as Gamepad[], onActive);
  return { g, inputs, reactions, host, pauseGame, menuAction, padPress, onActive, set(p: (FakePad | null)[]) { pads = p; g.poll(); } };
}

describe('gamepad adapter', () => {
  it('d-pad down in menu emits down', () => {
    const t = setup({ menu: true });
    t.set([pad(0, 0, [13])]);
    expect(t.menuAction.mock.calls).toEqual([['down']]);
    expect(t.inputs[0].axis).toBe(0);
  });
  it('standard menu buttons fire once per press using buttons 0, 1 and 9', () => {
    const t = setup({ menu: true });
    for (const button of [0, 1, 9]) {
      t.set([pad(0, 0, [button])]);
      t.set([pad(0, 0, [button])]);
      t.set([pad(0)]);
    }
    console.log('AC-2/AC-3 button 0 confirm, button 1 back, button 9 resume:', t.menuAction.mock.calls);
    expect(t.menuAction.mock.calls).toEqual([['confirm'], ['back'], ['pause']]);
  });
  it.each(['d-pad', 'stick'])('%s repeats menu directions after a delay while held', source => {
    vi.useFakeTimers();
    const t = setup({ menu: true });
    const p = pad(0, 0, source === 'd-pad' ? [13] : []);
    if (source === 'stick') p.axes[1] = 1;
    t.set([p]);
    expect(t.menuAction.mock.calls).toEqual([['down']]);
    vi.advanceTimersByTime(349); t.g.poll();
    expect(t.menuAction).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1); t.g.poll();
    expect(t.menuAction).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(100); t.g.poll();
    expect(t.menuAction).toHaveBeenCalledTimes(3);
    t.set([pad(0)]); t.set([p]);
    expect(t.menuAction).toHaveBeenCalledTimes(4);
  });
  it('Start pauses play once and a held A does not confirm when the menu opens', () => {
    const t = setup();
    t.set([pad(0, 1, [0, 9])]);
    console.log('AC-3 button 9 pause calls:', t.pauseGame.mock.calls.length);
    expect(t.pauseGame).toHaveBeenCalledTimes(1);
    expect(t.menuAction).not.toHaveBeenCalled();
    t.host.menuOpen = () => true;
    t.set([pad(0, 1, [0, 9])]);
    expect(t.menuAction).not.toHaveBeenCalled();
    t.set([pad(0)]); t.set([pad(0, 0, [9])]);
    expect(t.menuAction.mock.calls).toEqual([['pause']]);
  });
  it('only Start uses the pad pause callback; disconnect keeps the ordinary pause', () => {
    const t = setup(), padPause = vi.fn();
    Object.assign(t.host, { padPause });
    t.set([pad(0, 0, [9])]);
    expect(padPause).toHaveBeenCalledTimes(1);
    expect(t.pauseGame).not.toHaveBeenCalled();
    t.set([null]);
    expect(padPause).toHaveBeenCalledTimes(1);
    expect(t.pauseGame).toHaveBeenCalledTimes(1);
  });
  it('menu input works even when neither player selected a gamepad', () => {
    const t = setup({ menu: true }); t.host.env.devs = ['wasd', 'arrows'];
    t.set([pad(0, 0, [13])]);
    expect(t.g.has(0)).toBe(false);
    expect(t.menuAction.mock.calls).toEqual([['down']]);
  });
  it('non-standard pads keep play input and never navigate or pause', () => {
    const t = setup(); const p = { ...pad(0, 1, [0, 9, 13]), mapping: '' };
    t.set([p]);
    expect(t.inputs[0]).toMatchObject({ axis: 1, jump: true, jumpPressed: true });
    expect(t.pauseGame).not.toHaveBeenCalled();
    t.host.menuOpen = () => true; t.set([pad(0)]); t.set([p]);
    expect(t.menuAction).not.toHaveBeenCalled();
  });
  it('d-pad, stick, A and B keep their play behavior without menu actions', () => {
    const t = setup(); t.set([pad(0, 0.8, [0, 1, 13])]);
    expect(t.inputs[0]).toMatchObject({ axis: 1, jump: true, jumpPressed: true });
    expect(t.menuAction).not.toHaveBeenCalled();
    expect(t.pauseGame).not.toHaveBeenCalled();
  });
  it('disconnect clears menu holds and reconnect can navigate again', () => {
    const t = setup({ menu: true });
    t.set([pad(0, 0, [13])]); t.set([]); t.set([pad(0, 0, [13])]);
    expect(t.menuAction.mock.calls).toEqual([['down'], ['down']]);
  });
  it('a held direction or confirm from play waits for release after a menu opens', () => {
    vi.useFakeTimers();
    const t = setup(); const p = pad(0, 0, [0, 13]);
    t.set([p]); t.host.menuOpen = () => true; vi.advanceTimersByTime(1000); t.set([p]);
    expect(t.menuAction).not.toHaveBeenCalled();
    t.set([pad(0)]); t.set([pad(0, 0, [0])]);
    expect(t.menuAction.mock.calls).toEqual([['confirm']]);
  });
  describe('a jump button held from a menu into play (#2711)', () => {
    /** The wobble takes no jump: neither the held flag nor a press. */
    const NO_JUMP = { jump: false, jumpPressed: false }, JUMP = { jump: true, jumpPressed: true };
    it('A on Resume does not jump until it was released and pressed again', () => {
      const t = setup({ menu: true });
      t.set([pad(0)]);
      t.menuAction.mockImplementation(() => { t.host.menuOpen = () => false; });
      t.set([pad(0, 0, [0])]);
      expect(t.menuAction.mock.calls).toEqual([['confirm']]);
      expect(sample(t.inputs)[0]).toMatchObject(NO_JUMP);
      for (let n = 0; n < 3; n++) { t.g.poll(); expect(sample(t.inputs)[0]).toMatchObject(NO_JUMP); }
      t.set([pad(0)]);
      expect(sample(t.inputs)[0]).toMatchObject(NO_JUMP);
      t.set([pad(0, 0, [0])]);
      expect(sample(t.inputs)[0]).toMatchObject(JUMP);
    });
    it('each jump button waits for its own release', () => {
      const bindings = cloneBindings(DEFAULT_BINDINGS); bindings.pad.jump2 = 5;
      const t = setup({ menu: true, bindings });
      t.set([pad(0, 0, [5])]);
      t.host.menuOpen = () => false;
      t.g.poll();
      expect(sample(t.inputs)[0]).toMatchObject(NO_JUMP);
      t.set([pad(0, 0, [0, 5])]);   // a fresh press of the other jump button plays
      expect(sample(t.inputs)[0]).toMatchObject(JUMP);
      t.set([pad(0, 0, [5])]);
      expect(sample(t.inputs)[0]).toMatchObject(NO_JUMP);
      t.set([pad(0)]); t.set([pad(0, 0, [5])]);
      expect(sample(t.inputs)[0]).toMatchObject(JUMP);
    });
    it('each of two pads waits for its own release', () => {
      const t = setup({ bots: [false, false], two: true, menu: true });
      t.set([pad(0, 0, [0]), pad(1, 0, [0])]);
      t.host.menuOpen = () => false;
      t.g.poll();
      expect(sample(t.inputs)).toMatchObject([NO_JUMP, NO_JUMP]);
      t.set([pad(0), pad(1, 0, [0])]);
      t.set([pad(0, 0, [0]), pad(1, 0, [0])]);
      expect(sample(t.inputs)).toMatchObject([JUMP, NO_JUMP]);
      t.set([pad(0, 0, [0]), pad(1)]);
      t.set([pad(0, 0, [0]), pad(1, 0, [0])]);
      expect(sample(t.inputs)[1]).toMatchObject(JUMP);
    });
    it('a release while the reaction trigger is held counts', () => {
      const t = setup({ menu: true });
      t.set([pad(0, 0, [0])]);
      t.host.menuOpen = () => false;
      t.set([pad(0, 0, [0, 3])]); t.set([pad(0, 0, [3])]); t.set([pad(0, 0, [0])]);
      expect(sample(t.inputs)[0]).toMatchObject(JUMP);
    });
    it('a button held from a capture that ends with its screen does not jump', () => {
      const t = setup();
      t.g.claim(vi.fn(), vi.fn(), () => false);
      t.set([pad(0, 0, [0])]);
      t.g.poll();
      expect(sample(t.inputs)[0]).toMatchObject(NO_JUMP);
    });
    it.each([['stick', pad(0, 1, [0])], ['d-pad', pad(0, 0, [0, 15])]])('a held %s direction moves the wobble at once', (_name, p) => {
      const t = setup({ menu: true });
      t.set([p]);
      expect(t.inputs[0].axis).toBe(0);
      t.host.menuOpen = () => false;
      t.g.poll();
      expect(sample(t.inputs)[0]).toMatchObject({ axis: 1, ...NO_JUMP });
    });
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

describe('gamepad bindings (#838)', () => {
  const rebind = (edit: (b: Bindings) => void) => { const b = cloneBindings(DEFAULT_BINDINGS); edit(b); return b; };
  it('a standard pad jumps on the bound button, not on A', () => {
    const t = setup({ bindings: rebind(b => { b.pad.jump = 2; }) });
    t.set([pad(0, 0, [0])]);
    expect(t.inputs[0]).toMatchObject({ jump: false, jumpPressed: false });
    t.set([pad(0, 0, [2])]);
    expect(t.inputs[0]).toMatchObject({ jump: true, jumpPressed: true });
  });
  it('jump2 jumps too', () => {
    const t = setup({ bindings: rebind(b => { b.pad.jump2 = 5; }) });
    t.set([pad(0, 0, [5])]);
    expect(t.inputs[0]).toMatchObject({ jump: true, jumpPressed: true });
  });
  it('a non-standard pad keeps the fixed indices whatever the table says', () => {
    const t = setup({ bindings: rebind(b => { b.pad.jump = 2; b.pad.left = 4; }) });
    t.set([{ ...pad(0, 0, [0, 14]), mapping: '' }]);
    expect(t.inputs[0]).toMatchObject({ axis: -1, jump: true, jumpPressed: true });
  });
  it('rebound left and right buttons move; the stick still moves', () => {
    const t = setup({ bindings: rebind(b => { b.pad.left = 4; b.pad.right = 5; b.pad.aimLeft = 4; b.pad.aimRight = 5; }) });
    t.set([pad(0, 0, [4])]);
    expect(t.inputs[0].axis).toBe(-1);
    t.set([pad(0, 0, [14])]);
    expect(t.inputs[0].axis).toBe(0);
    t.set([pad(0, 1)]);
    expect(t.inputs[0].axis).toBe(1);
  });
  it('a rebound trigger holds the menu and the rebound aim buttons aim', () => {
    const t = setup({ bindings: rebind(b => { b.pad.trigger = 2; b.pad.aimUp = 6; }) });
    t.set([pad(0, 0, [3])]);
    expect(t.reactions[0].held).toBe(false);
    t.set([pad(0, 0, [2, 6])]);
    expect(t.reactions[0].held).toBe(true);
    expect(t.reactions[0].aim).toEqual({ x: 0, y: -1 });
    t.set([pad(0)]);
    expect(t.reactions[0].held).toBe(false);
  });
});

describe('gamepad capture (#838)', () => {
  function capturing() {
    const t = setup({ menu: true });
    t.set([pad(0, 0, [0])]);   // the press that opens capture
    expect(t.menuAction.mock.calls).toEqual([['confirm']]);
    t.menuAction.mockClear();
    const onButton = vi.fn(), onCancel = vi.fn();
    const stop = t.g.capture(onButton, onCancel);
    return { ...t, onButton, onCancel, stop };
  }
  it('ignores the opening press until every button is up, then reports the next press once', () => {
    const t = capturing();
    t.set([pad(0, 0, [0])]);
    t.set([pad(0, 0, [0, 2])]);
    expect(t.onButton).not.toHaveBeenCalled();
    t.set([pad(0)]);
    t.set([pad(0, 0, [2])]);
    expect(t.onButton.mock.calls).toEqual([[2]]);
    t.set([pad(0)]); t.set([pad(0, 0, [4])]);
    expect(t.onButton).toHaveBeenCalledTimes(1);
    expect(t.onCancel).not.toHaveBeenCalled();
    expect(t.menuAction).not.toHaveBeenCalled();
  });
  it('a captured A does not confirm on the next poll', () => {
    const t = capturing();
    t.set([pad(0)]); t.set([pad(0, 0, [0])]);
    expect(t.onButton.mock.calls).toEqual([[0]]);
    t.set([pad(0, 0, [0])]);
    expect(t.menuAction).not.toHaveBeenCalled();
    t.set([pad(0)]); t.set([pad(0, 0, [0])]);
    expect(t.menuAction.mock.calls).toEqual([['confirm']]);
  });
  it('B cancels without a back action', () => {
    const t = capturing();
    t.set([pad(0)]); t.set([pad(0, 0, [1])]); t.set([pad(0, 0, [1])]);
    expect(t.onCancel).toHaveBeenCalledTimes(1);
    expect(t.onButton).not.toHaveBeenCalled();
    expect(t.menuAction).not.toHaveBeenCalled();
  });
  it('losing the last standard pad cancels', () => {
    const t = capturing();
    t.set([pad(0)]); t.set([{ ...pad(1), mapping: '' }]);
    expect(t.onCancel).toHaveBeenCalledTimes(1);
    expect(t.onButton).not.toHaveBeenCalled();
  });
  it('a pad that connects with a button held counts only after that button is released', () => {
    const t = capturing();
    t.set([pad(0)]);
    t.set([pad(0), pad(1, 0, [2])]);
    expect(t.onButton).not.toHaveBeenCalled();
    t.set([pad(0), pad(1)]); t.set([pad(0), pad(1, 0, [3])]);
    expect(t.onButton.mock.calls).toEqual([[3]]);
  });
  it('no pause and no play input while capturing', () => {
    const t = setup();
    t.g.capture(vi.fn(), vi.fn());
    t.set([pad(0, 1, [9])]);
    expect(t.pauseGame).not.toHaveBeenCalled();
    expect(t.inputs[0]).toMatchObject({ axis: 0, jump: false });
  });
  it('the stop function ends capture silently', () => {
    const t = capturing();
    t.set([pad(0)]);
    t.stop();
    t.set([pad(0, 0, [2])]);
    expect(t.onButton).not.toHaveBeenCalled();
    expect(t.onCancel).not.toHaveBeenCalled();
    t.set([pad(0)]); t.set([pad(0, 0, [0])]);
    expect(t.menuAction.mock.calls).toEqual([['confirm']]);
  });
  it('state() reports a live pad and a standard mapping', () => {
    const t = setup();
    t.set([]);
    expect(t.g.state()).toMatchObject({ connected: false, standard: false });
    t.set([{ ...pad(0), mapping: '' }]);
    expect(t.g.state()).toMatchObject({ connected: true, standard: false });
    t.set([{ ...pad(0), mapping: '' }, pad(1)]);
    expect(t.g.state()).toMatchObject({ connected: true, standard: true });
  });

  // #2300 AC-4: any fresh press of any pad skips the result screen's XP bar, in the menu or out of it, without taking the press.
  it.each([true, false])('reports each fresh button press once, menu open: %s', menu => {
    const t = setup({ menu, phase: 'gameover' });
    t.set([pad(0, 0, [0])]);
    t.set([pad(0, 0, [0])]);
    expect(t.padPress).toHaveBeenCalledTimes(1);
    t.set([pad(0, 0, [0, 3])]);
    expect(t.padPress).toHaveBeenCalledTimes(2);
    t.set([pad(0)]); t.set([pad(0, 0.9)]);                   // a stick tilt is no press
    expect(t.padPress).toHaveBeenCalledTimes(2);
    t.set([pad(0), { ...pad(1, 0, [2]), mapping: '' }]);      // any pad, any mapping
    expect(t.padPress).toHaveBeenCalledTimes(3);
    if (menu) expect(t.menuAction.mock.calls[0]).toEqual(['confirm']);   // the press still does its own job
  });
});

describe('pad side claim (#2571)', () => {
  interface IdPad extends FakePad { id: string }
  function idPad(index: number, id: string, pressed: number[] = [], mapping = 'standard'): IdPad {
    return { ...pad(index, 0, pressed), id, mapping };
  }
  function claimSetup(opts: { mode?: string; devs?: [string, string]; two?: boolean; menu?: boolean; saved?: [string, string] } = {}) {
    let pads: (IdPad | null)[] = [];
    const mode = opts.mode ?? '2p';
    const host = {
      env: { devs: opts.devs ?? ['gamepad', 'gamepad'], isBot: () => false, twoHumans: () => opts.two ?? (mode === '2p' || mode === 'tournament') },
      menuOpen: () => opts.menu ?? true,
      phase: () => 'menu',
      mode: () => mode,
      padClaims: () => opts.saved,
      pauseGame: vi.fn(), menuAction: vi.fn(), padPress: vi.fn(),
      bindings: () => cloneBindings(DEFAULT_BINDINGS),
    } as unknown as InputHost;
    const sources = newSourceInputs();
    const g = createGamepad({ host, sources, reactions: [newReactionIntent(), newReactionIntent()] }, () => pads as unknown as Gamepad[]);
    return { g, host, inputs: sources.gamepad, set(p: (IdPad | null)[]) { pads = p; g.poll(); } };
  }
  /** The pad index that steers `side`: the only pad whose stick moves that side's input. */
  function ownerOf(t: ReturnType<typeof claimSetup>, side: number, pads: IdPad[]): number | null {
    for (const p of pads) {
      const moved = pads.map(q => ({ ...q, axes: [q === p ? 1 : 0, 0] }));
      t.set(moved);
      if (t.inputs[side].axis === 1) { t.set(pads); return p.index; }
    }
    t.set(pads);
    return null;
  }
  /** Lets the claim see the pads idle, then `index` presses button 0 and releases it. */
  function press(t: ReturnType<typeof claimSetup>, pads: IdPad[], index: number, button = 0): void {
    t.set(pads);
    t.set(pads.map(p => p.index === index ? idPad(p.index, p.id, [button], p.mapping) : p));
    t.set(pads);
  }

  it('the pressing pad takes side 0 and the other pad side 1, also after a reconnect', () => {
    const t = claimSetup();
    const pads = [idPad(0, 'Pad A'), idPad(1, 'Pad B')];
    t.set(pads);
    expect(t.g.state().claimNeeded).toBe(true);
    const onPad = vi.fn(), onCancel = vi.fn();
    t.g.claim(p => { onPad(p); t.g.assign(0, p.index); }, onCancel);
    press(t, pads, 1);
    expect(onPad).toHaveBeenCalledWith({ index: 1, id: 'Pad B' });
    expect(onCancel).not.toHaveBeenCalled();
    const host = t.host as unknown as { menuOpen: () => boolean; phase: () => string };
    host.menuOpen = () => false; host.phase = () => 'play';
    expect(ownerOf(t, 0, pads), 'expected has(0) owner to be pad 1').toBe(1);
    expect(ownerOf(t, 1, pads)).toBe(0);
    expect(t.g.state()).toMatchObject({ claimNeeded: false, sides: ['Pad B', 'Pad A'] });
    t.set([null, pads[1]]);
    t.set(pads);
    expect(ownerOf(t, 0, pads)).toBe(1);
    expect(ownerOf(t, 1, pads)).toBe(0);
  });
  it('a pad without the standard mapping can claim', () => {
    const t = claimSetup();
    const pads = [idPad(0, 'Pad A'), idPad(1, 'Odd pad', [], '')];
    t.set(pads);
    const onPad = vi.fn();
    t.g.claim(onPad, vi.fn());
    press(t, pads, 1, 3);
    expect(onPad).toHaveBeenCalledWith({ index: 1, id: 'Odd pad' });
  });
  it('button 1 cancels the claim', () => {
    const t = claimSetup();
    const pads = [idPad(0, 'Pad A'), idPad(1, 'Pad B')];
    t.set(pads);
    const onPad = vi.fn(), onCancel = vi.fn();
    t.g.claim(onPad, onCancel);
    press(t, pads, 0, 1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onPad).not.toHaveBeenCalled();
  });
  it('a press held when the claim starts, or while another pad holds a button, does not claim', () => {
    const t = claimSetup();
    const held = [idPad(0, 'Pad A', [0]), idPad(1, 'Pad B')];
    t.set(held);
    const onPad = vi.fn();
    t.g.claim(onPad, vi.fn());
    t.set(held); t.set(held);
    expect(onPad).not.toHaveBeenCalled();
    press(t, [idPad(0, 'Pad A'), idPad(1, 'Pad B')], 1);
    expect(onPad).toHaveBeenCalledWith({ index: 1, id: 'Pad B' });
  });
  it('with one pad no press claims', () => {
    const t = claimSetup();
    const one = [idPad(0, 'Pad A')];
    t.set(one);
    const onPad = vi.fn();
    t.g.claim(onPad, vi.fn());
    press(t, one, 0);
    expect(onPad).not.toHaveBeenCalled();
    expect(t.g.state().claimNeeded).toBe(false);
  });
  it('a saved claim gives each pad its stored side by model name, whatever the connection order', () => {
    const t = claimSetup({ saved: ['Pad A', 'Pad B'], menu: false });
    const pads = [idPad(0, 'Pad B'), idPad(1, 'Pad A')];
    t.set(pads);
    expect(t.g.state()).toMatchObject({ claimNeeded: false, sides: ['Pad A', 'Pad B'] });
    expect(ownerOf(t, 0, pads)).toBe(1);
    expect(ownerOf(t, 1, pads)).toBe(0);
  });
  it.each([
    ['two pads of the same model', [idPad(0, 'Pad A'), idPad(1, 'Pad A')], ['Pad A', 'Pad A']],
    ['a stored model not connected', [idPad(0, 'Pad A'), idPad(1, 'Pad C')], ['Pad A', 'Pad B']],
    ['two connected pads of one stored model', [idPad(0, 'Pad A'), idPad(1, 'Pad A'), idPad(2, 'Pad B')], ['Pad A', 'Pad B']],
  ])('with %s the saved claim does not apply and the claim step shows', (_name, pads, saved) => {
    const t = claimSetup({ saved: saved as [string, string], menu: false });
    t.set(pads);
    expect(t.g.state().claimNeeded).toBe(true);
    expect(ownerOf(t, 0, pads)).toBe(0);
  });
  it('a session claim wins over the saved claim, also for two pads of the same model', () => {
    const t = claimSetup({ saved: ['Pad A', 'Pad B'] });
    const pads = [idPad(0, 'Pad A'), idPad(1, 'Pad B')];
    t.set(pads);
    t.g.assign(0, 1);
    expect(t.g.state()).toMatchObject({ claimNeeded: false, sides: ['Pad B', 'Pad A'] });
    const same = claimSetup();
    const twins = [idPad(0, 'Pad A'), idPad(1, 'Pad A')];
    same.set(twins);
    same.g.assign(1, 0);
    const host = same.host as unknown as { menuOpen: () => boolean };
    host.menuOpen = () => false;
    expect(same.g.state().claimNeeded).toBe(false);
    expect(ownerOf(same, 0, twins)).toBe(1);
    expect(ownerOf(same, 1, twins)).toBe(0);
  });
  it.each([
    ['one human', { mode: 'bot', two: false, devs: ['gamepad', 'gamepad'] as [string, string] }],
    ['online', { mode: 'online', two: false }],
    ['tournament', { mode: 'tournament' }],
    ['a keyboard side', { devs: ['gamepad', 'wasd'] as [string, string] }],
  ])('%s needs no claim and keeps connection order', (_name, opts) => {
    const t = claimSetup({ ...opts, menu: false });
    const pads = [idPad(0, 'Pad A'), idPad(1, 'Pad B')];
    t.set(pads);
    expect(t.g.state().claimNeeded).toBe(false);
    expect(ownerOf(t, 0, pads)).toBe(0);
  });
  // Tournament rule (ruling R2): a tournament has no claim step, but a saved or session claim still pins the sides.
  it('tournament with both humans on pads: a saved claim gives each pad its stored side', () => {
    const t = claimSetup({ mode: 'tournament', saved: ['Pad A', 'Pad B'], menu: false });
    const pads = [idPad(0, 'Pad B'), idPad(1, 'Pad A')];
    t.set(pads);
    expect(t.g.state()).toMatchObject({ claimNeeded: false, sides: ['Pad A', 'Pad B'] });
    expect(ownerOf(t, 0, pads)).toBe(1);
    expect(ownerOf(t, 1, pads)).toBe(0);
  });
  it('tournament with two pads of the same model name: the saved claim cannot apply, connection order decides', () => {
    const t = claimSetup({ mode: 'tournament', saved: ['Pad A', 'Pad B'], menu: false });
    const pads = [idPad(0, 'Pad A'), idPad(1, 'Pad A')];
    t.set(pads);
    expect(ownerOf(t, 0, pads)).toBe(0);
    expect(ownerOf(t, 1, pads)).toBe(1);
  });
  // Documents today's behaviour: the claim names two pads, a third pad steers nothing.
  it('three connected pads: the pressing pad takes the left side, the first-connected other pad the right side', () => {
    const t = claimSetup();
    const pads = [idPad(0, 'Pad A'), idPad(1, 'Pad B'), idPad(2, 'Pad C')];
    t.set(pads);
    expect(t.g.state().claimNeeded).toBe(true);
    const onPad = vi.fn();
    t.g.claim(p => { onPad(p); t.g.assign(0, p.index); }, vi.fn());
    press(t, pads, 2);
    expect(onPad).toHaveBeenCalledWith({ index: 2, id: 'Pad C' });
    const host = t.host as unknown as { menuOpen: () => boolean; phase: () => string };
    host.menuOpen = () => false; host.phase = () => 'play';
    expect(ownerOf(t, 0, pads)).toBe(2);
    expect(ownerOf(t, 1, pads)).toBe(0);
    expect(t.g.state()).toMatchObject({ claimNeeded: false, sides: ['Pad C', 'Pad A'] });
  });
  it('a button held when "Choose sides" is activated by a pad does not claim; the next fresh press does', () => {
    const t = claimSetup();
    const idle = [idPad(0, 'Pad A'), idPad(1, 'Pad B')];
    t.set(idle);
    const confirm = [idPad(0, 'Pad A', [0]), idPad(1, 'Pad B')];
    t.set(confirm);   // pad 0 confirms the control and still holds A as the claim starts
    const onPad = vi.fn();
    t.g.claim(onPad, vi.fn());
    t.set(confirm); t.set(confirm);
    expect(onPad).not.toHaveBeenCalled();
    t.set(idle);
    expect(onPad).not.toHaveBeenCalled();
    press(t, idle, 0);
    expect(onPad).toHaveBeenCalledWith({ index: 0, id: 'Pad A' });
  });
  // #2572: a saved pad that is not connected at match start.
  it('a side whose saved pad is absent takes the free pad; the present pad keeps its side', () => {
    const t = claimSetup({ saved: ['Pad A', 'Pad B'], menu: false });
    const pads = [idPad(0, 'Pad C'), idPad(1, 'Pad B')];   // Pad A (left) is absent, Pad C connected first
    t.set(pads);
    expect(ownerOf(t, 1, pads)).toBe(1);
    expect(ownerOf(t, 0, pads)).toBe(0);
    expect(t.g.fallback()).toEqual({ absent: [true, false], free: ['Pad C'] });
  });
  it('with no free pad the absent side has none and the present pad keeps its side', () => {
    const t = claimSetup({ saved: ['Pad A', 'Pad B'], menu: false });
    const pads = [idPad(0, 'Pad B')];
    t.set(pads);
    expect(ownerOf(t, 1, pads)).toBe(0);
    expect(t.g.has(0)).toBe(false);
    expect(t.g.fallback()).toEqual({ absent: [true, false], free: [] });
  });
  it('no fallback while both saved pads are connected, none without a saved claim, none under a session claim', () => {
    const both = claimSetup({ saved: ['Pad A', 'Pad B'], menu: false });
    both.set([idPad(0, 'Pad B'), idPad(1, 'Pad A')]);
    expect(both.g.fallback()).toBeNull();
    const none = claimSetup({ menu: false });
    none.set([idPad(0, 'Pad A')]);
    expect(none.g.fallback()).toBeNull();
    const session = claimSetup({ saved: ['Pad A', 'Pad B'], menu: false });
    const pads = [idPad(0, 'Pad C'), idPad(1, 'Pad D')];
    session.set(pads);
    session.g.assign(0, 1);
    expect(session.g.fallback()).toBeNull();
  });
});

describe('gamepad on a result board (#3259)', () => {
  it('sends directions and a fresh confirm to the board, never a button held from the match', () => {
    const t = setup({ phase: 'over' });
    let shown = false;
    const resultBoard = vi.fn((_action?: string) => shown);
    t.host.resultBoard = resultBoard;
    const actions = () => resultBoard.mock.calls.filter(c => c.length).map(c => c[0]);
    t.set([pad(0, 0, [0])]);
    shown = true;
    t.set([pad(0, 0, [0])]);
    expect(actions()).toEqual([]);
    t.set([pad(0)]); t.set([pad(0, 0, [13])]); t.set([pad(0)]); t.set([pad(0, 0, [0])]);
    expect(actions()).toEqual(['down', 'confirm']);
    expect(t.inputs[0].jump).toBe(false);
    expect(t.menuAction).not.toHaveBeenCalled();
    t.set([pad(0)]); t.set([pad(0, 0, [1])]); t.set([pad(0)]); t.set([pad(0, 0, [9])]);
    expect(actions()).toEqual(['down', 'confirm']);
  });
});
