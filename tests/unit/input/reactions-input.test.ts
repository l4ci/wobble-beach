import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachInput } from '../../../src/input';
import { aimToSlot } from '../../../src/game/reactions';
import { createGamepad } from '../../../src/input/gamepad';
import { setFit } from '../../../src/render/view';
import { newPlayerInput, newReactionIntent, type InputHost, type InputSource } from '../../../src/input/types';
import { DEFAULT_BINDINGS, cloneBindings, type Bindings } from '../../../src/config/bindings';

// Real adapters through the public API; only the browser boundary is faked (same approach as runtime.test.ts).
function setup(selection: InputSource[] = ['wasd', 'arrows', 'mouse'], opts: { two?: boolean; reactionsOn?: boolean; bindings?: Bindings } = {}) {
  vi.useFakeTimers();
  setFit(800, 600, 1);
  const listeners = new Map<string, EventListener[]>();
  const listen = (name: string, cb: EventListener) => listeners.set(name, [...listeners.get(name) ?? [], cb]);
  const element = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, remove() {}, closest: () => null, querySelector: () => element() });
  const canvas = { ...element(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }), addEventListener() {}, requestPointerLock() {} } as unknown as HTMLCanvasElement;
  vi.stubGlobal('addEventListener', listen);
  vi.stubGlobal('document', { getElementById: () => element(), addEventListener: listen, createElement: element, body: { appendChild() {} } });
  vi.stubGlobal('window', {});
  vi.stubGlobal('screen', { orientation: { type: 'landscape-primary' } });
  vi.stubGlobal('innerWidth', 800); vi.stubGlobal('innerHeight', 600);
  vi.stubGlobal('navigator', { getGamepads: () => [] });
  let menu = false;
  const two = opts.two ?? false;
  const host = {
    env: { devs: ['wasd', 'arrows'], selection: () => selection, isBot: (i: number) => !two && i === 1, twoHumans: () => two },
    canvas, menuOpen: () => menu, phase: () => 'play', touchJump: () => 'stick', touchLayout: () => ({ fixed: false, autoHide: false }), tiltSensitivity: () => 5,
    startOrRestart: vi.fn(), pauseGame() {}, autoPause() {}, sceneClick: vi.fn(), sceneFxAt: vi.fn(), tourHidden: () => true, mode: () => 'solo',
    reactionsOn: () => opts.reactionsOn ?? true,
    bindings: () => bindings,
  } as unknown as InputHost;
  const bindings = opts.bindings ?? cloneBindings(DEFAULT_BINDINGS);
  const api = attachInput(host);
  const emit = (name: string, fields: object = {}) => {
    const event = { type: name, target: element(), preventDefault() {}, ...fields } as unknown as Event;
    for (const cb of listeners.get(name) ?? []) cb(event);
  };
  return {
    api, emit, sample: (i = 0) => api.sample()[i], r: (i = 0) => api.reactions[i],
    key: (code: string, up = false) => emit(up ? 'keyup' : 'keydown', { code }),
    slot: (i = 0) => aimToSlot(api.reactions[i].aim.x, api.reactions[i].aim.y),
    menu: (value: boolean) => { menu = value; api.poll(); },
    mouse: (name: string, x: number, y: number, button = 0, buttons = 0, id = 1) => emit(name, { pointerType: 'mouse', pointerId: id, clientX: x, clientY: y, button, buttons }),
  };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('keyboard reaction trigger', () => {
  it('Q opens the menu; the wobble gets neutral input while A, D and W are down', () => {
    const t = setup();
    t.key('KeyQ');
    expect(t.r().held).toBe(true);
    t.key('KeyA'); t.key('KeyW');
    expect(t.sample()).toMatchObject({ left: false, right: false, jump: false, jumpPressed: false });
    t.key('KeyQ', true);
    expect(t.r().held).toBe(false);
    // the keys are still down: movement resumes once the menu is closed
    expect(t.sample()).toMatchObject({ left: true, jump: true });
  });

  it('aims up, down and the four diagonals; left or right alone selects nothing', () => {
    const t = setup();
    t.key('KeyQ');
    const aim = (codes: string[]) => { for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) t.key(c, true); for (const c of codes) t.key(c); return t.slot(); };
    expect(aim(['KeyW'])).toBe(0);
    expect(aim(['KeyW', 'KeyD'])).toBe(1);
    expect(aim(['KeyS', 'KeyD'])).toBe(2);
    expect(aim(['KeyS'])).toBe(3);
    expect(aim(['KeyS', 'KeyA'])).toBe(4);
    expect(aim(['KeyW', 'KeyA'])).toBe(5);
    expect(aim(['KeyA'])).toBeNull();
    expect(aim(['KeyD'])).toBeNull();
  });

  it('KeyS is unbound outside the menu', () => {
    const t = setup();
    const prevent = vi.fn();
    t.emit('keydown', { code: 'KeyS', preventDefault: prevent });
    expect(prevent).not.toHaveBeenCalled();
    expect(t.sample()).toMatchObject({ left: false, right: false, jump: false });
  });

  it('releasing keeps the aim for the app, closing the menu by blur or a menu opening cancels it', () => {
    const t = setup();
    t.key('KeyQ'); t.key('KeyW');
    t.key('KeyQ', true);
    expect(t.slot()).toBe(0);   // the controller reads it at this release
    t.key('KeyQ'); t.key('KeyW');
    t.emit('blur', { target: globalThis.window });
    expect(t.r().held).toBe(false);
    expect(t.slot()).toBeNull();   // cancelled: no slot to send
    t.key('KeyQ'); t.key('KeyW');
    t.menu(true);
    expect(t.r().held).toBe(false);
    expect(t.slot()).toBeNull();
  });

  it('the arrow player uses Period and ArrowDown (bound only while open)', () => {
    const t = setup(['arrows']);
    t.key('Period');
    expect(t.r().held).toBe(true);
    t.key('ArrowDown');
    expect(t.slot()).toBe(3);
    t.key('ArrowLeft');
    expect(t.slot()).toBe(4);
    expect(t.sample()).toMatchObject({ left: false, right: false, jump: false });
  });

  it('purist mode: the trigger does nothing', () => {
    const t = setup(['wasd'], { reactionsOn: false });
    t.key('KeyQ');
    expect(t.r().held).toBe(false);
  });

  it('two local players: WASD and arrows hold their menus at once, each with its own aim', () => {
    const t = setup(['wasd'], { two: true });
    t.key('KeyQ'); t.key('Period');
    expect(t.r(0).held).toBe(true);
    expect(t.r(1).held).toBe(true);
    t.key('KeyW'); t.key('ArrowDown');
    expect(t.slot(0)).toBe(0);
    expect(t.slot(1)).toBe(3);
    expect(t.api.sample()).toEqual([expect.objectContaining({ left: false, right: false, jump: false }), expect.objectContaining({ left: false, right: false, jump: false })]);
  });
});

describe('keyboard bindings are read live from the host (#838)', () => {
  const rebind = (edit: (b: Bindings) => void) => { const b = cloneBindings(DEFAULT_BINDINGS); edit(b); return b; };
  it('a rebound jump: J jumps, W no longer does, Space (jump2) still does', () => {
    const t = setup(['wasd'], { bindings: rebind(b => { b.wasd.jump = 'KeyJ'; }) });
    t.key('KeyJ');
    expect(t.sample()).toMatchObject({ jump: true, jumpPressed: true });
    t.key('KeyJ', true);
    const prevent = vi.fn();
    t.emit('keydown', { code: 'KeyW', preventDefault: prevent });
    expect(t.sample()).toMatchObject({ jump: false, jumpPressed: false });
    expect(prevent).not.toHaveBeenCalled();
    t.key('KeyW', true);
    t.key('Space');
    expect(t.sample()).toMatchObject({ jump: true, jumpPressed: true });
  });
  it('the arrow set moves with its table', () => {
    const t = setup(['arrows'], { bindings: rebind(b => { b.arrows.left = 'KeyJ'; b.arrows.right = 'KeyL'; }) });
    t.key('KeyJ');
    expect(t.sample()).toMatchObject({ left: true, right: false });
    t.key('KeyJ', true); t.key('KeyL');
    expect(t.sample()).toMatchObject({ left: false, right: true });
    t.key('KeyL', true); t.key('ArrowLeft');
    expect(t.sample()).toMatchObject({ left: false, right: false });
  });
  it('a rebound aim key aims only while the menu is open; the old key then only moves', () => {
    const t = setup(['wasd'], { bindings: rebind(b => { b.wasd.aimLeft = 'KeyZ'; }) });
    t.key('KeyQ'); t.key('KeyS');
    const prevent = vi.fn();
    t.emit('keydown', { code: 'KeyZ', preventDefault: prevent });
    expect(prevent).toHaveBeenCalled();
    expect(t.r().aim.x).toBeCloseTo(-Math.SQRT1_2);
    expect(t.r().aim.y).toBeCloseTo(Math.SQRT1_2);
    expect(t.slot()).toBe(4);
    t.key('KeyZ', true);
    expect(t.r().aim).toEqual({ x: 0, y: 1 });
    t.key('KeyA');
    expect(t.r().aim).toEqual({ x: 0, y: 1 });
    expect(t.sample()).toMatchObject({ left: false });
    t.key('KeyS', true); t.key('KeyQ', true);
    expect(t.sample()).toMatchObject({ left: true });
  });
  it('a rebound trigger opens and releases the menu; the old one does nothing', () => {
    const t = setup(['wasd'], { bindings: rebind(b => { b.wasd.trigger = 'KeyE'; }) });
    t.key('KeyQ');
    expect(t.r().held).toBe(false);
    t.key('KeyE');
    expect(t.r().held).toBe(true);
    t.key('KeyE', true);
    expect(t.r().held).toBe(false);
  });
  it('two players on one keyboard each use their own set', () => {
    const t = setup(['wasd'], { two: true, bindings: rebind(b => { b.wasd.jump = 'KeyJ'; b.arrows.jump = 'KeyI'; b.arrows.left = 'KeyK'; }) });
    t.key('KeyJ'); t.key('KeyI'); t.key('KeyK');
    const [a, b] = t.api.sample();
    expect(a).toMatchObject({ jumpPressed: true, left: false });
    expect(b).toMatchObject({ jumpPressed: true, left: true });
  });
});

describe('mouse reaction trigger', () => {
  it('the right button opens the menu and never jumps; movement aims', () => {
    const t = setup(['mouse']);
    t.mouse('pointerdown', 300, 300, 2, 2);
    expect(t.r().held).toBe(true);
    expect(t.sample()).toMatchObject({ jump: false, jumpPressed: false });
    t.mouse('pointermove', 300, 240, 0, 2);   // up
    expect(t.slot()).toBe(0);
    t.mouse('pointermove', 360, 330, 0, 2);   // down right
    expect(t.slot()).toBe(2);
    t.mouse('pointerup', 360, 330, 2, 0);
    expect(t.r().held).toBe(false);
    expect(t.slot()).toBe(2);
  });

  it('a quick left tap jumps in the no-lock fallback, a drag or a long press does not', () => {
    const t = setup(['mouse']);
    t.mouse('pointerdown', 300, 300, 0, 1);
    t.mouse('pointerup', 300, 300, 0, 0);
    expect(t.sample()).toMatchObject({ jumpPressed: true });
    t.mouse('pointerdown', 300, 300, 0, 1);
    t.mouse('pointermove', 340, 300, 0, 1);
    t.mouse('pointerup', 340, 300, 0, 0);
    expect(t.sample().jumpPressed).toBe(false);
    t.mouse('pointerdown', 300, 300, 0, 1);
    vi.advanceTimersByTime(400);
    t.mouse('pointerup', 300, 300, 0, 0);
    expect(t.sample().jumpPressed).toBe(false);
  });

  it('a right button pressed during a left hold (pointermove) opens the menu and stops the follow target', () => {
    const t = setup(['mouse']);
    t.mouse('pointerdown', 300, 300, 0, 1);
    t.mouse('pointermove', 320, 300, 0, 3);
    expect(t.r().held).toBe(true);
    expect(t.sample().dragX).toBeNull();
    t.mouse('pointermove', 320, 300, 0, 1);
    expect(t.r().held).toBe(false);
  });
});

describe('gamepad reaction trigger', () => {
  function pad(pressed: number[], axes = [0, 0]) {
    return { index: 0, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })) } as unknown as Gamepad;
  }
  function rig() {
    let pads: Gamepad[] = [];
    const host = { env: { devs: ['auto', 'auto'], isBot: (i: number) => i === 1, twoHumans: () => false }, menuOpen: () => false, phase: () => 'play', pauseGame() {}, bindings: () => DEFAULT_BINDINGS } as unknown as InputHost;
    const inputs: [ReturnType<typeof newPlayerInput>, ReturnType<typeof newPlayerInput>] = [newPlayerInput(), newPlayerInput()];
    const reactions: [ReturnType<typeof newReactionIntent>, ReturnType<typeof newReactionIntent>] = [newReactionIntent(), newReactionIntent()];
    const g = createGamepad({ host, inputs, reactions }, () => pads);
    return { inputs, reactions, set(p: Gamepad[]) { pads = p; g.poll(); } };
  }
  it('button 3 holds the menu; the stick aims and the wobble stands still', () => {
    const t = rig();
    t.set([pad([3], [0.8, -0.9])]);
    expect(t.reactions[0].held).toBe(true);
    expect(t.inputs[0].axis).toBe(0);
    expect(aimToSlot(t.reactions[0].aim.x, t.reactions[0].aim.y)).toBe(1);
    t.set([pad([3, 0], [0, 1])]);
    expect(t.inputs[0].jump).toBe(false);
    expect(aimToSlot(t.reactions[0].aim.x, t.reactions[0].aim.y)).toBe(3);
    t.set([pad([], [0, 1])]);
    expect(t.reactions[0].held).toBe(false);
    expect(aimToSlot(t.reactions[0].aim.x, t.reactions[0].aim.y)).toBe(3);   // kept for the release
  });
  it('the D-pad aims too', () => {
    const t = rig();
    t.set([pad([3, 12])]);
    expect(aimToSlot(t.reactions[0].aim.x, t.reactions[0].aim.y)).toBe(0);
  });
  it('losing the pad cancels without a slot', () => {
    const t = rig();
    t.set([pad([3], [0, 1])]);
    t.set([]);
    expect(t.reactions[0].held).toBe(false);
    expect(aimToSlot(t.reactions[0].aim.x, t.reactions[0].aim.y)).toBeNull();
  });
});
