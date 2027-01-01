import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachInput } from '../../../src/input';
import { setFit } from '../../../src/render/view';
import type { InputHost, InputSource } from '../../../src/input/types';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';

// Only browser boundaries are faked; exercise real adapters through the public API.
function trackedElement() {
  const classes = new Set<string>();
  const el: Record<string, unknown> = {
    style: {}, remove() {}, closest: () => null,
    classList: {
      add: (n: string) => classes.add(n), remove: (n: string) => classes.delete(n),
      toggle: (n: string, on?: boolean) => (on ?? !classes.has(n)) ? classes.add(n) : classes.delete(n),
      contains: (n: string) => classes.has(n),
    },
  };
  const knob = { style: {}, classList: { add() {}, remove() {}, toggle() {} } };
  el.querySelector = () => knob;
  el.getBoundingClientRect = () => el.rect ?? { left: 0, top: 0, width: 0, height: 0 };
  el.offsetWidth = 0;
  return el as unknown as HTMLElement;
}

function setup(initial: InputSource[] = ['wasd', 'arrows', 'mouse', 'gamepad'], bounds = { left: 0, top: 0, width: 800, height: 600 }, opts: { track?: boolean; two?: boolean } = {}) {
  vi.useFakeTimers();
  setFit(800, 600, 1);
  const listeners = new Map<string, EventListener[]>();
  const listen = (name: string, cb: EventListener) => listeners.set(name, [...listeners.get(name) ?? [], cb]);
  const element = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, remove() {}, closest: () => null, querySelector: () => element() });
  const canvas = { ...element(), getBoundingClientRect: () => bounds, addEventListener() {}, requestPointerLock() {} } as unknown as HTMLCanvasElement;
  vi.stubGlobal('addEventListener', listen);
  const tracked = new Map<string, ReturnType<typeof trackedElement>>();
  const byId = (id: string) => { if (!tracked.has(id)) tracked.set(id, trackedElement()); return tracked.get(id)!; };
  vi.stubGlobal('document', { getElementById: (id: string) => opts.track ? byId(id) : element(), addEventListener: listen, createElement: element, body: { appendChild() {} } });
  vi.stubGlobal('window', {});
  const waiting = { help: false };
  vi.stubGlobal('getComputedStyle', () => ({ visibility: waiting.help ? 'hidden' : 'visible' }));
  vi.stubGlobal('screen', { orientation: { type: 'landscape-primary' } });
  vi.stubGlobal('innerWidth', 800); vi.stubGlobal('innerHeight', 600);
  let selected = initial, pads: Gamepad[] = [], menu = false, phase = 'play';
  const cfg = { fixed: false, autoHide: false, jump: 'stick' as 'stick' | 'button', two: opts.two ?? false };
  vi.stubGlobal('navigator', { getGamepads: () => pads });
  const host = {
    env: { devs: initial.includes('touch') ? ['touch', 'touch'] : ['wasd', 'arrows'], selection: () => selected, isBot: (i: number) => !cfg.two && i === 1, twoHumans: () => cfg.two },
    canvas, menuOpen: () => menu, phase: () => phase, touchJump: () => cfg.jump, touchLayout: () => ({ fixed: cfg.fixed, autoHide: cfg.autoHide }), tiltSensitivity: () => 5, bindings: () => DEFAULT_BINDINGS,
    startOrRestart: vi.fn(), pauseGame() {}, autoPause() {}, sceneClick: vi.fn(), tourHidden: () => true, mode: () => 'solo', blobX: () => 200,
  } as unknown as InputHost;
  const api = attachInput(host);
  const emit = (name: string, fields: object = {}) => {
    const event = { type: name, target: element(), preventDefault() {}, ...fields } as unknown as Event;
    for (const cb of listeners.get(name) ?? []) cb(event);
  };
  return {
    api, host, emit, cfg, byId, waiting, sceneClick: host.sceneClick, sample: () => api.sample()[0],
    select: (value: InputSource[]) => { selected = value; api.poll(); },
    menu: (value: boolean) => { menu = value; api.poll(); },
    setPhase: (value: string) => { phase = value; api.poll(); },
    pad: (axis: number, jump = false) => { pads = [{ index: 0, axes: [axis], buttons: [{ pressed: jump }] } as unknown as Gamepad]; api.poll(); },
    unplug: () => { pads = []; api.poll(); },
    keyDown: (code: string) => emit('keydown', { code }), keyUp: (code: string) => emit('keyup', { code }),
    pointer: (name: string, id: number, x: number, y: number, type = 'touch', button = 0) => emit(name, { pointerType: type, pointerId: id, clientX: x, clientY: y, button, buttons: 1 }),
    angle: (beta: number) => { emit('deviceorientation', { beta, gamma: 0 }); api.poll(); },
  };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('a tap dismisses the help line, but not while it waits behind another hint (#3158)', () => {
  const rt = setup(['touch'], undefined, { track: true }), help = rt.byId('help');
  help.style.opacity = '';
  rt.waiting.help = true;
  rt.pointer('pointerdown', 1, 600, 300); rt.pointer('pointerup', 1, 600, 300);
  expect(help.style.opacity).toBe('');
  rt.waiting.help = false;
  rt.pointer('pointerdown', 2, 600, 300);
  expect(help.style.opacity).toBe('0');
});

describe('idle touch layout classes (#344)', () => {
  type Row = { name: string; fixed: boolean; autoHide: boolean; jump: 'stick' | 'button'; two?: boolean; menu?: boolean; source?: InputSource[]; stick: boolean; btn: boolean; tj?: boolean };
  const rows: Row[] = [
    { name: 'fixed, shown, button', fixed: true, autoHide: false, jump: 'button', stick: true, btn: true },
    { name: 'fixed, shown, stick jump', fixed: true, autoHide: false, jump: 'stick', stick: true, btn: false, tj: true },
    { name: 'fixed + autoHide', fixed: true, autoHide: true, jump: 'button', stick: false, btn: false },
    { name: 'floating, shown before first touch', fixed: false, autoHide: false, jump: 'button', stick: true, btn: false },
    { name: 'floating + autoHide', fixed: false, autoHide: true, jump: 'button', stick: false, btn: false },
    { name: 'two humans', fixed: true, autoHide: false, jump: 'button', two: true, stick: false, btn: false },
    { name: 'menu open', fixed: true, autoHide: false, jump: 'button', menu: true, stick: false, btn: false },
    { name: 'non-touch source', fixed: true, autoHide: false, jump: 'button', source: ['wasd'], stick: false, btn: false },
  ];
  it.each(rows)('syncLayout classes per (fixed, autoHide, touchJump, twoHumans, menuOpen, touch source): $name', r => {
    const t = setup(r.source ?? ['touch'], undefined, { track: true });
    Object.assign(t.cfg, { fixed: r.fixed, autoHide: r.autoHide, jump: r.jump, two: r.two ?? false });
    t.menu(r.menu ?? false);
    const stick = t.byId('stick') as HTMLElement, btn = t.byId('jumpbtn') as HTMLElement;
    expect(stick.classList.contains('idle')).toBe(r.stick);
    expect(btn.classList.contains('idle')).toBe(r.btn);
    if (r.tj !== undefined) expect(stick.classList.contains('tj-stick')).toBe(r.tj);
  });

  it('idle controls hide again when a menu opens', () => {
    const t = setup(['touch'], undefined, { track: true });
    Object.assign(t.cfg, { fixed: true, jump: 'button' });
    t.menu(false);
    expect((t.byId('stick') as HTMLElement).classList.contains('idle')).toBe(true);
    t.menu(true);
    expect((t.byId('stick') as HTMLElement).classList.contains('idle')).toBe(false);
    expect((t.byId('jumpbtn') as HTMLElement).classList.contains('idle')).toBe(false);
  });

  it('hides idle controls at game over and restores them on rematch, not between points or sets (#580)', () => {
    const t = setup(['touch'], undefined, { track: true });
    Object.assign(t.cfg, { fixed: true, jump: 'button' });
    const shown = () => [(t.byId('stick') as HTMLElement).classList.contains('idle'), (t.byId('jumpbtn') as HTMLElement).classList.contains('idle')];
    for (const p of ['play', 'point', 'setend']) { t.setPhase(p); expect(shown(), p).toEqual([true, true]); }
    t.setPhase('over');
    expect(shown()).toEqual([false, false]);
    t.setPhase('countdown');
    expect(shown()).toEqual([true, true]);
  });

  it('releases a held touch stick when the match ends (#580)', () => {
    const t = setup(['touch'], undefined, { track: true });
    Object.assign(t.cfg, { fixed: false, autoHide: false, jump: 'button' });
    t.pointer('pointerdown', 1, 100, 400);
    expect((t.byId('stick') as HTMLElement).classList.contains('active')).toBe(true);
    t.setPhase('over');
    expect((t.byId('stick') as HTMLElement).classList.contains('active')).toBe(false);
  });

  it('a right-half tap flashes .pressed on #jumpbtn', () => {
    const t = setup(['touch'], undefined, { track: true });
    Object.assign(t.cfg, { fixed: true, autoHide: true, jump: 'button' });
    t.menu(false);
    t.pointer('pointerdown', 1, 600, 400);
    expect((t.byId('jumpbtn') as HTMLElement).classList.contains('pressed')).toBe(true);
    vi.advanceTimersByTime(300);
    expect((t.byId('jumpbtn') as HTMLElement).classList.contains('pressed')).toBe(false);
  });
});

describe('input runtime', () => {
  it.each(['#online-end', '#online-quick-bar', '#online-pause'])('blocks scenery behind %s while keeping free menu scenery interactive', area => {
    const t = setup(['touch']);
    t.emit('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 600, clientY: 400, button: 0,
      target: { closest: (selector: string) => selector.includes(area) ? {} : null },
    });
    expect(t.sceneClick).not.toHaveBeenCalled();
    t.menu(true);
    t.pointer('pointerdown', 2, 600, 400);
    expect(t.sceneClick).toHaveBeenCalledTimes(1);
    expect(t.sceneClick).toHaveBeenLastCalledWith(600, 400, { ground: true, pointerType: 'touch', menu: true });
  });

  it('keeps toolbar activation native without restarting or jumping', () => {
    const t = setup(['wasd']);
    for (const code of ['Enter', 'Space']) t.emit('keydown', { code,
      target: { tagName: 'BUTTON', closest: (selector: string) => selector.includes('#app-controls') ? {} : null },
    });
    expect(t.host.startOrRestart).not.toHaveBeenCalled();
    expect(t.sample()).toMatchObject({ jump: false, jumpPressed: false });
  });

  it('preserves native toolbar touch and prevents gameplay behind it', () => {
    const t = setup(['touch']);
    const preventDefault = vi.fn();
    const target = { closest: (selector: string) => selector.includes('#app-controls') ? {} : null };
    t.emit('touchstart', { target, preventDefault });
    t.emit('touchend', { target, preventDefault });
    t.emit('pointerdown', { target, preventDefault, pointerType: 'touch', pointerId: 3, clientX: 700, clientY: 30, button: 0 });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(t.sceneClick).not.toHaveBeenCalled();
    expect(t.sample()).toMatchObject({ jump: false, jumpPressed: false });
  });

  it('lets a toast take its tap while the court keeps every touch default blocked (#1749)', () => {
    const t = setup(['touch']);
    const court = vi.fn(), toast = vi.fn();
    const courtTarget = { closest: () => null };
    const toastTarget = { closest: (selector: string) => selector.split(', ').includes('#toast') ? {} : null };
    for (const name of ['touchstart', 'touchend', 'dblclick', 'selectstart', 'gesturestart', 'contextmenu']) t.emit(name, { target: courtTarget, preventDefault: court });
    expect(court).toHaveBeenCalledTimes(6);
    for (const name of ['touchstart', 'touchend']) t.emit(name, { target: toastTarget, preventDefault: toast });
    expect(toast).not.toHaveBeenCalled();
  });

  it('tells the scenery about a tap only after a short press without movement (#2943)', () => {
    const tapped = vi.fn(), t = setup(['mouse', 'touch']);
    (t.sceneClick as ReturnType<typeof vi.fn>).mockReturnValue(tapped);
    const press = (type: string, hold: number, dx: number, end = 'pointerup') => {
      tapped.mockClear();
      t.pointer('pointerdown', 1, 200, 300, type); vi.advanceTimersByTime(hold);
      if (dx) t.pointer('pointermove', 1, 200 + dx, 300, type);
      t.pointer(end, 1, 200, 300, type);
      return tapped.mock.calls.length;
    };
    for (const type of ['touch', 'mouse']) {
      expect(press(type, 80, 0)).toBe(1);
      expect(press(type, 400, 0)).toBe(0);
      expect(press(type, 80, 30)).toBe(0);
      expect(press(type, 80, 0, 'pointercancel')).toBe(0);
    }
  });

  it('keeps the stick and the jump as fast as before when the press may be a tap', () => {
    const t = setup(['touch']);
    (t.sceneClick as ReturnType<typeof vi.fn>).mockReturnValue(vi.fn());
    t.pointer('pointerdown', 1, 200, 300); t.pointer('pointermove', 1, 260, 300);
    expect(t.sample().axis).toBeGreaterThan(0);
  });

  it('never offers a press to the figures while the mouse is captured, nor a jump press during a rally', () => {
    const t = setup(['mouse', 'touch']), figure = () => (t.sceneClick as ReturnType<typeof vi.fn>).mock.lastCall![2].figure;
    t.cfg.jump = 'button';
    t.pointer('pointerdown', 1, 600, 400);
    expect(figure()).toBe(false);
    t.setPhase('point'); t.pointer('pointerdown', 2, 600, 400);
    expect(figure()).toBe(true);
    t.pointer('pointerdown', 3, 300, 200, 'mouse');
    expect(figure()).toBe(true);
    Object.assign(document, { pointerLockElement: t.host.canvas }); t.emit('pointerlockchange');
    t.pointer('pointerdown', 4, 300, 200, 'mouse');
    expect(figure()).toBe(false);
  });

  it('keeps a tap that jumps away from the figures: two players on touch, and tilt', () => {
    const two = setup(['touch'], undefined, { two: true }), tilt = setup(['tilt']);
    const figure = (t: typeof two) => (t.sceneClick as ReturnType<typeof vi.fn>).mock.lastCall![2].figure;
    for (const t of [two, tilt]) for (const [phase, answers] of [['countdown', false], ['serve', false], ['play', false], ['setend', true]] as const) {
      t.setPhase(phase);
      t.pointer('pointerdown', 1, 200, 300);
      expect(figure(t), phase).toBe(answers);
      t.pointer('pointerup', 1, 200, 300);
    }
  });

  it('passes mouse/touch precision to scenery without consuming jump and cancel input', () => {
    const t = setup(['mouse', 'touch']);
    t.cfg.jump = 'button';   // right-half tap jumps only with a jump button (#345)
    t.pointer('pointerdown', 1, 600, 400);
    expect(t.sceneClick).toHaveBeenLastCalledWith(600, 400, { ground: false, pointerType: 'touch', figure: false });
    expect(t.sample()).toMatchObject({ jump: true, jumpPressed: true });
    t.pointer('pointercancel', 1, 600, 400);
    expect(t.sample().jump).toBe(false);
    t.pointer('pointerdown', 2, 300, 200, 'mouse');
    expect(t.sceneClick).toHaveBeenLastCalledWith(300, 200, { ground: false, pointerType: 'mouse', figure: true });
    const calls = (t.sceneClick as ReturnType<typeof vi.fn>).mock.calls.length;
    t.pointer('pointerdown', 3, 300, 200, 'mouse', 2);
    expect(t.sceneClick).toHaveBeenCalledTimes(calls);
    // The right button opens the reaction menu (maintainer ruling on #769): it is no longer a jump.
    expect(t.sample().jump).toBe(false);
    expect(t.api.reactions[0].held).toBe(true);
    t.pointer('pointercancel', 3, 300, 200, 'mouse', 2);
    expect(t.api.reactions[0].held).toBe(false);
    expect(t.sample().jump).toBe(false);
  });

  it('uses actual canvas bounds for mouse targets, scene clicks and gaze after viewport offsets (#294)', () => {
    const t = setup(['mouse'], { left: 120, top: 70, width: 800, height: 600 });
    t.pointer('pointerdown', 1, 441, 270, 'mouse');
    expect(t.sample().dragX).toBe(321);
    expect(t.host.sceneClick).toHaveBeenCalledWith(321, 200, expect.objectContaining({ pointerType: 'mouse' }));
    t.pointer('pointermove', 1, 520, 370, 'mouse');
    expect(t.sample().dragX).toBe(400);
    expect(t.api.look).toEqual({ x: 400, y: 300 });
  });

  it('combines a resized letterbox fit with offset client coordinates (#294)', () => {
    const t = setup(['mouse'], { left: 24, top: 60, width: 400, height: 600 });
    setFit(400, 600, 1);
    t.pointer('pointerdown', 1, 224, 360, 'mouse');
    expect(t.sample().dragX).toBe(400);
    expect(t.host.sceneClick).toHaveBeenCalledWith(200, 300, expect.objectContaining({ pointerType: 'mouse' }));
    t.pointer('pointermove', 1, 224, 360, 'mouse');
    expect(t.api.look).toEqual({ x: 400, y: 300 });
  });

  it('selects touch halves from visible canvas bounds rather than layout viewport width (#294)', () => {
    const t = setup(['touch'], { left: 300, top: 70, width: 400, height: 600 });
    t.pointer('pointerdown', 1, 450, 470); // left of canvas midpoint 500, right of layout midpoint 400
    t.pointer('pointermove', 1, 399, 470);
    expect(t.sample()).toMatchObject({ axis: -1, jump: false });
  });

  it('stick jump with floating controls starts the stick on the right half too (#345)', () => {
    const t = setup(['touch']);
    t.pointer('pointerdown', 1, 600, 400);
    t.pointer('pointermove', 1, 649, 400);
    expect(t.sample()).toMatchObject({ axis: 1, jump: false });
    t.pointer('pointerup', 1, 649, 400);
    expect(t.sample()).toMatchObject({ axis: 0 });
  });

  it.each([false, true])('keeps the half split for button jump (fixed=%s)', fixed => {
    const t = setup(['touch']);
    Object.assign(t.cfg, { jump: 'button', fixed, autoHide: fixed });
    t.pointer('pointerdown', 1, 600, 400);
    t.pointer('pointermove', 1, 649, 400);
    expect(t.sample()).toMatchObject({ axis: 0, jump: true, jumpPressed: true });
  });

  it.each([false, true])('stick jump starts across the bottom width without tap jumps (fixed=%s) (#429)', fixed => {
    const t = setup(['touch']);
    Object.assign(t.cfg, { fixed, autoHide: fixed });
    const starts = [];
    for (const x of [8, 200, 400, 600, 792]) {
      t.pointer('pointerdown', 1, x, 550);
      t.pointer('pointermove', 1, x - 50, 550);
      starts.push(t.sample());
      t.pointer('pointerup', 1, x - 50, 550);
      expect(t.sample()).toMatchObject({ axis: 0, jump: false, jumpPressed: false });
    }
    expect(starts).toEqual(Array.from({ length: 5 }, () => expect.objectContaining({ axis: -1, jump: false, jumpPressed: false })));
  });

  it.each([false, true])('ignores extra fingers and releases stick jumps without rearming early (fixed=%s) (#429)', fixed => {
    const t = setup(['touch']);
    Object.assign(t.cfg, { fixed, autoHide: fixed });
    t.pointer('pointerdown', 1, 600, 550);
    t.pointer('pointerdown', 2, 200, 550);
    t.pointer('pointermove', 2, 251, 499);
    expect(t.sample()).toMatchObject({ axis: 0, jump: false, jumpPressed: false });
    t.pointer('pointerup', 2, 251, 499);
    t.pointer('pointermove', 1, 600, 519);
    expect(t.sample()).toMatchObject({ jump: true, jumpPressed: true });
    t.pointer('pointerdown', 3, 700, 550);
    t.pointer('pointermove', 1, 600, 520);
    expect(t.sample()).toMatchObject({ jump: true, jumpPressed: false });
    t.pointer('pointermove', 1, 600, 550);
    t.pointer('pointermove', 1, 600, 519);
    expect(t.sample()).toMatchObject({ jump: true, jumpPressed: true });
    t.pointer('pointercancel', 1, 600, 519);
    expect(t.sample()).toMatchObject({ axis: 0, jump: false, jumpPressed: false });
    // An ignored finger never takes over when the controlling finger ends.
    t.pointer('pointermove', 3, 649, 499);
    t.pointer('pointerup', 3, 649, 499);
    expect(t.sample()).toMatchObject({ axis: 0, jump: false, jumpPressed: false });
  });

  describe('only the controls take taps: one person, fixed, not hidden (#3247)', () => {
    type Rect = { left: number; top: number; width: number; height: number };
    const layout = (jump: 'stick' | 'button') => {
      const t = setup(['touch'], undefined, { track: true });
      Object.assign(t.cfg, { fixed: true, jump });
      const rect = (id: string, r: Rect) => Object.assign(t.byId(id), { rect: r, offsetWidth: r.width });
      rect('stick', jump === 'stick' ? { left: 24, top: 420, width: 156, height: 156 } : { left: 24, top: 490, width: 170, height: 86 });
      if (jump === 'button') rect('jumpbtn', { left: 686, top: 486, width: 90, height: 90 });
      t.menu(false);
      return t;
    };

    it('ignores free court and takes the jump button with 10px around it', () => {
      const t = layout('button');
      for (const [x, y] of [[600, 300], [400, 550], [670, 531]]) {
        t.pointer('pointerdown', 1, x!, y!);
        expect(t.sample()).toMatchObject({ jump: false, jumpPressed: false });
        t.pointer('pointerup', 1, x!, y!);
      }
      t.pointer('pointerdown', 2, 678, 531);
      expect(t.sample()).toMatchObject({ jump: true, jumpPressed: true });
    });

    it('starts the stick only on the stick', () => {
      const t = layout('button');
      t.pointer('pointerdown', 1, 300, 300); t.pointer('pointermove', 1, 360, 300);
      expect(t.sample().axis).toBe(0);
      t.pointer('pointerup', 1, 360, 300);
      t.pointer('pointerdown', 2, 100, 530); t.pointer('pointermove', 2, 160, 530);
      expect(t.sample().axis).toBe(1);
    });

    it('reads the cross from its middle: the arrow under the finger, slides and diagonals', () => {
      const t = layout('stick');   // middle at 102, 498
      t.pointer('pointerdown', 1, 160, 498);
      expect(t.sample()).toMatchObject({ axis: 1, jump: false });
      t.pointer('pointermove', 1, 140, 460);
      expect(t.sample()).toMatchObject({ jump: true, jumpPressed: true });
      expect(t.sample().axis).toBeGreaterThan(0);
      t.pointer('pointermove', 1, 102, 440);
      expect(t.sample()).toMatchObject({ axis: 0, jump: true, jumpPressed: false });
      t.pointer('pointermove', 1, 40, 498);
      expect(t.sample()).toMatchObject({ axis: -1, jump: false });
      t.pointer('pointerup', 1, 40, 498);
      expect(t.sample()).toMatchObject({ axis: 0, jump: false });
    });

    it('scales the travel of the stick with its size', () => {
      const t = layout('button');
      Object.assign(t.byId('stick'), { offsetWidth: 85 });   // drawn twice as wide as its own box: 200 %
      t.pointer('pointerdown', 1, 60, 530); t.pointer('pointermove', 1, 111, 530);
      expect(t.sample().axis).toBeGreaterThan(0);
      expect(t.sample().axis).toBeLessThan(1);   // the same travel is full deflection at 100 %
    });
  });

  it.each(['stick', 'button'] as const)('keeps one touch half per local player with %s jumps (#429)', jump => {
    const t = setup(['touch'], undefined, { two: true });
    Object.assign(t.cfg, { fixed: true, jump });
    t.pointer('pointerdown', 1, 200, 550);
    t.pointer('pointermove', 1, 251, 550);
    expect(t.api.sample()).toMatchObject([{ axis: 1, jump: false }, { axis: 0, jump: false }]);
    t.pointer('pointerdown', 2, 600, 550);
    t.pointer('pointermove', 2, 549, 550);
    expect(t.api.sample()).toMatchObject([{ axis: 1, jump: false }, { axis: -1, jump: false }]);
    t.pointer('pointercancel', 1, 251, 550);
    expect(t.api.sample()).toMatchObject([{ axis: 0 }, { axis: -1 }]);
    t.pointer('pointercancel', 2, 549, 550);
    expect(t.api.sample()).toMatchObject([{ axis: 0 }, { axis: 0 }]);
  });

  describe('cancelled two-player stick contact (#2650)', () => {
    const halves = [{ name: 'left', si: 0, x: 200 }, { name: 'right', si: 1, x: 600 }];
    const idle = { axis: 0, jump: false, jumpPressed: false };
    function twoPlayer() {
      const t = setup(['touch'], undefined, { two: true });
      const made = vi.spyOn(document, 'createElement');
      // Each jump effect is one element created by the stick adapter.
      return { ...t, effects: () => made.mock.calls.length };
    }

    it.each(halves)('$name half: a cancel at 100 ms releases the stick without a jump or effect; a release still taps', ({ si, x }) => {
      const t = twoPlayer();
      t.pointer('pointerdown', 1, x, 550);
      vi.advanceTimersByTime(100);
      t.pointer('pointercancel', 1, x, 550);
      expect(t.api.sample()).toEqual([expect.objectContaining(idle), expect.objectContaining(idle)]);
      expect(t.effects()).toBe(0);
      t.pointer('pointerdown', 2, x, 550);
      vi.advanceTimersByTime(100);
      t.pointer('pointerup', 2, x, 550);
      const tapped = t.api.sample();
      expect(tapped[si]).toMatchObject({ axis: 0, jump: false, jumpPressed: true });
      expect(tapped[1 - si]).toMatchObject(idle);
      expect(t.effects()).toBe(1);
      expect(t.api.sample()[si]).toMatchObject(idle);
    });

    it.each(halves)('$name half: a cancelled drag releases the stick without a jump', ({ si, x }) => {
      const t = twoPlayer();
      t.pointer('pointerdown', 1, x, 550);
      t.pointer('pointermove', 1, x + 51, 550);
      expect(t.api.sample()[si]).toMatchObject({ axis: 1 });
      vi.advanceTimersByTime(100);
      t.pointer('pointercancel', 1, x + 51, 550);
      expect(t.api.sample()).toEqual([expect.objectContaining(idle), expect.objectContaining(idle)]);
      expect(t.effects()).toBe(0);
    });

    it.each(halves)('$name half: the 180 ms boundary holds for a release, a cancel never jumps', ({ si, x }) => {
      const t = twoPlayer();
      const contact = (ms: number, end: string) => {
        t.pointer('pointerdown', 1, x, 550);
        vi.advanceTimersByTime(ms);
        t.pointer(end, 1, x, 550);
        return t.api.sample()[si].jumpPressed;
      };
      expect(contact(179, 'pointerup')).toBe(true);
      expect(contact(180, 'pointerup')).toBe(false);
      expect(contact(179, 'pointercancel')).toBe(false);
      expect(contact(180, 'pointercancel')).toBe(false);
      expect(t.effects()).toBe(1);
    });

    it.each(halves)('$name half: a second finger keeps its held jump through the cancel', ({ si, x }) => {
      const t = twoPlayer();
      t.pointer('pointerdown', 1, x, 550);
      t.pointer('pointerdown', 2, x + 40, 500);
      expect(t.api.sample()[si]).toMatchObject({ jump: true, jumpPressed: true });
      expect(t.effects()).toBe(1);
      vi.advanceTimersByTime(100);
      t.pointer('pointercancel', 1, x, 550);
      const held = t.api.sample();
      expect(held[si]).toMatchObject({ axis: 0, jump: true, jumpPressed: false });
      expect(held[1 - si]).toMatchObject(idle);
      expect(t.effects()).toBe(1);
      t.pointer('pointerup', 2, x + 40, 500);
      expect(t.api.sample()[si]).toMatchObject(idle);
    });

    it.each(halves)('$name half: the other player keeps stick and jump through the cancel', ({ si, x }) => {
      const t = twoPlayer();
      const other = 1 - si, ox = 800 - x;
      t.pointer('pointerdown', 1, ox, 550);
      t.pointer('pointermove', 1, ox + 51, 550);
      t.pointer('pointerdown', 2, ox + 20, 500);
      expect(t.api.sample()[other]).toMatchObject({ axis: 1, jump: true, jumpPressed: true });
      t.pointer('pointerdown', 3, x, 550);
      vi.advanceTimersByTime(100);
      t.pointer('pointercancel', 3, x, 550);
      const after = t.api.sample();
      expect(after[si]).toMatchObject(idle);
      expect(after[other]).toMatchObject({ axis: 1, jump: true, jumpPressed: false });
      expect(t.effects()).toBe(1);
    });
  });

  it('keeps keyboard sets and held jump keys independent through release and idle gamepad polling', () => {
    const t = setup(); t.pad(0);
    t.keyDown('KeyA'); t.keyDown('ArrowLeft'); t.keyDown('KeyW'); t.keyDown('Space'); t.keyDown('ArrowUp');
    expect(t.sample()).toMatchObject({ left: true, jump: true, jumpPressed: true });
    t.pad(0); t.keyUp('KeyA'); t.keyUp('KeyW'); t.keyUp('ArrowUp');
    expect(t.sample()).toMatchObject({ left: true, jump: true, jumpPressed: false });
    t.keyUp('ArrowLeft'); t.keyUp('Space');
    expect(t.sample()).toMatchObject({ left: false, jump: false });
  });
  it('combines keys, mouse target and gamepad axis without a source release clearing another jump', () => {
    const t = setup();
    t.keyDown('KeyD'); t.keyDown('KeyW');
    t.pointer('pointerdown', 1, 321, 200, 'mouse');
    t.pad(-1, true);
    expect(t.sample()).toMatchObject({ right: true, dragX: 321, axis: -1, jump: true });
    t.pad(0); // neutral pad must preserve the keyboard jump
    expect(t.sample()).toMatchObject({ right: true, dragX: 321, axis: 0, jump: true });
    t.pad(1, true); t.keyUp('KeyW');
    t.pointer('pointerup', 1, 321, 200, 'mouse');
    expect(t.sample()).toMatchObject({ right: true, dragX: null, axis: 1, jump: true });
    t.unplug();
    expect(t.sample()).toMatchObject({ right: true, axis: 0, jump: false });
  });

  it('hands neutral gamepad axis to the touch stick and preserves independent touch jumps', () => {
    const t = setup(['gamepad', 'touch']);
    t.pointer('pointerdown', 1, 200, 400); t.pointer('pointermove', 1, 149, 369);
    t.pad(1);
    expect(t.sample()).toMatchObject({ axis: 1, jump: true, jumpPressed: true });
    t.pad(0);
    expect(t.sample()).toMatchObject({ axis: -1, jump: true, jumpPressed: false });
    t.pad(1, true); t.pointer('pointerup', 1, 149, 369);
    expect(t.sample()).toMatchObject({ axis: 1, jump: true });
    t.pad(0);
    expect(t.sample()).toMatchObject({ axis: 0, jump: false });
  });

  it('hands neutral gamepad axis to tilt and keeps tilt taps independent', () => {
    const t = setup(['gamepad', 'tilt']);
    t.angle(20); t.angle(5); t.pad(1);
    t.pointer('pointerdown', 1, 600, 400);
    expect(t.sample()).toMatchObject({ axis: 1, jump: true });
    t.pad(0);
    expect(t.sample()).toMatchObject({ axis: -1, jump: true });
    t.pad(1, true); t.pointer('pointerup', 1, 600, 400);
    expect(t.sample()).toMatchObject({ axis: 1, jump: true });
    t.pad(0); t.angle(20);
    expect(t.sample()).toMatchObject({ axis: 0, jump: false });
  });

  it('ignores disabled pads, supports hotplug, and clears only a disabled source', () => {
    const t = setup(['wasd', 'touch']);
    t.keyDown('KeyA'); t.keyDown('KeyW'); t.pad(1, true);
    expect(t.sample()).toMatchObject({ left: true, axis: 0, jump: true });
    t.pointer('pointerdown', 1, 200, 400); t.pointer('pointermove', 1, 251, 369);
    expect(t.sample()).toMatchObject({ left: true, axis: 1, jump: true });
    t.select(['wasd']);
    expect(t.sample()).toMatchObject({ left: true, axis: 0, jump: true });
    t.keyUp('KeyW');
    expect(t.sample().jump).toBe(false);
    t.select(['wasd', 'gamepad']);
    expect(t.sample()).toMatchObject({ left: true, axis: 1, jump: true });
    t.select(['wasd']);
    expect(t.sample()).toMatchObject({ left: true, axis: 0, jump: false, jumpPressed: false });
    t.select(['arrows']); t.select(['wasd']);
    expect(t.sample().left).toBe(false); // disabling does not leave held keys behind
  });

  it.each(['blur', 'menu', 'reset'] as const)('%s clears held state and pending edges from every source', reset => {
    const t = setup(['wasd', 'mouse', 'touch', 'gamepad']);
    t.keyDown('KeyA'); t.keyDown('KeyW');
    t.pointer('pointerdown', 1, 321, 200, 'mouse');
    t.pointer('pointerdown', 2, 200, 400); t.pointer('pointermove', 2, 251, 369);
    t.pad(-1, true);
    if (reset === 'blur') t.emit('blur');
    else if (reset === 'menu') t.menu(true);
    else t.api.resetAll();
    expect(t.sample()).toEqual({ left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null });
  });

  it('does not resurrect old keys or pointer drags after reset and ignores disabled key events', () => {
    const t = setup();
    t.keyDown('KeyW'); t.keyDown('Space');
    t.pointer('pointerdown', 1, 321, 200, 'mouse');
    t.api.resetAll();
    t.pointer('pointermove', 1, 500, 200, 'mouse');
    t.keyDown('KeyW'); t.keyUp('Space');
    expect(t.sample()).toMatchObject({ jump: true, dragX: null });
    t.keyUp('KeyW');
    expect(t.sample().jump).toBe(false);
    t.select(['arrows']); t.keyDown('KeyA'); t.keyDown('KeyW');
    t.select(['wasd']); t.keyUp('KeyA');
    expect(t.sample()).toMatchObject({ left: false, jump: false, jumpPressed: false });
  });

  it('releasing a touch jump leaves the mouse side without a jump and the other side idle', () => {
    const t = setup(['mouse', 'touch']);
    t.cfg.jump = 'button';
    t.pointer('pointerdown', 1, 600, 400);
    t.pointer('pointerdown', 2, 321, 200, 'mouse', 2);
    expect(t.sample().jump).toBe(true);   // the touch jump; the mouse right button only opens the reaction menu
    t.pointer('pointerup', 1, 600, 400);
    expect(t.sample().jump).toBe(false);
    expect(t.api.sample()[1]).toEqual({ left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null });
    t.pointer('pointerup', 2, 321, 200, 'mouse', 2);
    expect(t.sample().jump).toBe(false);
  });

});

describe('text fields in a menu', () => {
  it.each(['INPUT', 'TEXTAREA'])('%s keeps its keys, and Escape leaves the field instead of the screen (#3096)', tagName => {
    const t = setup(), menuKey = vi.fn(), escape = vi.fn(), preventDefault = vi.fn(), blur = vi.fn();
    Object.assign(t.host, { menuKey, escape }); t.menu(true);
    const target = { tagName, blur, closest: () => null };
    for (const code of ['Space', 'Enter', 'ArrowUp', 'KeyA']) t.emit('keydown', { code, target, preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    t.emit('keydown', { code: 'Escape', target, preventDefault });
    expect(blur).toHaveBeenCalledOnce();
    expect(menuKey).not.toHaveBeenCalled(); expect(escape).not.toHaveBeenCalled();
  });
});

it('a focused button of a result board does not also start the next match (#3259)', () => {
  const rt = setup();
  const on = (matches: string) => ({ closest: (selector: string) => selector.includes(matches) ? {} : null, tagName: 'BUTTON' });
  for (const code of ['Enter', 'NumpadEnter', 'Space']) for (const board of ['#gameover button', '#online-end button']) rt.emit('keydown', { code, target: on(board) });
  expect(rt.host.startOrRestart).not.toHaveBeenCalled();
  rt.emit('keydown', { code: 'Enter', target: on('no button') });
  rt.emit('keydown', { code: 'Space', target: on('no button') });
  expect(rt.host.startOrRestart).toHaveBeenCalledTimes(2);
});
