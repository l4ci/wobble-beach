import { describe, expect, it, vi } from 'vitest';
import { createTilt, tiltAngle, tiltAxis, tiltFullDeg, type TiltSource } from '../../../src/input/tilt';
import { newSourceInputs, type InputHost } from '../../../src/input/types';
import type { Device } from '../../../src/config/types';

describe('tiltAxis', () => {
  it('is 0 inside the dead zone', () => {
    expect(tiltAxis(2.9, 0)).toBe(0);
    expect(tiltAxis(-2.9, 0)).toBe(0);
  });
  it('reaches ±1 at full deflection and stays clamped beyond it', () => {
    expect(tiltAxis(15, 0)).toBe(1);
    expect(tiltAxis(-40, 0)).toBe(-1);
  });
  it('9° lies linearly between dead zone and full deflection (0.5)', () => {
    expect(tiltAxis(9, 0)).toBeCloseTo(0.5, 5);
  });
  it('the neutral pose shifts the zero', () => {
    expect(tiltAxis(30, 30)).toBe(0);
    expect(tiltAxis(45, 30)).toBe(1);
    expect(tiltAxis(15, 30)).toBe(-1);
  });
});

describe('tiltAngle', () => {
  const e = { beta: 10, gamma: -20 };
  it('landscape uses beta, secondary flips the sign', () => {
    expect(tiltAngle(e, 'landscape-primary')).toBe(10);
    expect(tiltAngle(e, 'landscape-secondary')).toBe(-10);
  });
  it('portrait uses gamma, secondary flips the sign', () => {
    expect(tiltAngle(e, 'portrait-primary')).toBe(-20);
    expect(tiltAngle(e, 'portrait-secondary')).toBe(20);
  });
  it('missing values give null', () => {
    expect(tiltAngle({ beta: null, gamma: null }, 'landscape-primary')).toBeNull();
  });
});

function setup(opts: { devs?: [Device, Device]; phase?: string; permission?: 'granted' | 'denied' | 'none'; orientation?: string; tournament?: boolean } = {}) {
  let sensitivity = 5;
  let phase = opts.phase ?? 'menu';
  let orientation = opts.orientation ?? 'landscape-primary';
  let onEvent: (e: { beta: number | null; gamma: number | null }) => void = () => {};
  let onVisible: () => void = () => {};
  let onFocus: () => void = () => {};
  const devs = opts.devs ?? ['tilt', 'auto'];
  const host = {
    env: { devs, isBot: (i: number) => !opts.tournament && i === 1, twoHumans: () => !!opts.tournament },
    tiltSensitivity: () => sensitivity,
    menuOpen: () => false,
    phase: () => phase,
  } as unknown as InputHost;
  const sources = newSourceInputs(), inputs = sources.tilt;
  const answer = opts.permission === 'granted' || opts.permission === 'denied' ? opts.permission : null;
  const requestPermission = answer ? vi.fn(async () => answer) : undefined;
  const source: TiltSource = {
    onOrientation: cb => { onEvent = cb; },
    onVisible: cb => { onVisible = cb; },
    onFocus: cb => { onFocus = cb; },
    orientation: () => orientation,
    requestPermission,
  };
  const states: string[] = [];
  const t = createTilt({ host, sources }, source, s => states.push(s));
  return {
    t, inputs, sources, states, requestPermission,
    setSensitivity: (v: number) => { sensitivity = v; },
    angle: (beta: number) => onEvent({ beta, gamma: 0 }),
    setPhase: (p: string) => { phase = p; },
    setOrientation: (o: string) => { orientation = o; },
    show: () => onVisible(),
    focus: () => onFocus(),
    gamma: (gamma: number) => onEvent({ beta: 0, gamma }),
    raw: (beta: number, gamma: number) => onEvent({ beta, gamma }),
  };
}

describe('createTilt', () => {
  it('the first pose is the neutral pose; axis is set only in poll', () => {
    const s = setup({ phase: 'play' });
    s.angle(20);                       // neutral pose
    s.angle(35);                       // +15° → full right
    expect(s.inputs[0].axis).toBe(0);  // no poll yet
    s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
    s.angle(5);
    s.t.poll();
    expect(s.inputs[0].axis).toBe(-1);
  });
  it('poll leaves sides without a tilt device alone', () => {
    const s = setup({ devs: ['wasd', 'tilt'], phase: 'play' });
    s.sources.wasd[0].axis = 0.4;      // the keyboard writes its own source
    s.angle(0); s.angle(30); s.t.poll();
    expect(s.sources.wasd[0].axis).toBe(0.4);
    expect(s.inputs[0].axis).toBe(0);
    expect(s.t.has(0)).toBe(false);
  });
  it('a phase change to countdown sets the neutral pose to the current pose', () => {
    const s = setup({ phase: 'menu' });
    s.angle(0); s.t.poll();
    s.angle(30);                       // pose at the start
    s.setPhase('countdown'); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.angle(45); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
  });
  it('visibilitychange: an event before the return does not count, the first one after it is the zero', () => {
    const s = setup({ phase: 'play' });
    s.angle(0);
    s.angle(80);                       // angle before the return
    s.show();
    s.t.poll();
    expect(s.inputs[0].axis).toBe(0);  // no angle since the return
    s.angle(10);                       // first pose after it = zero
    s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.angle(25); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
  });
  it('recalibrate makes the last pose the zero', () => {
    const s = setup({ phase: 'play' });
    s.angle(0); s.angle(40);
    s.t.recalibrate();
    s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
  });
  it('an orientation change resets the neutral pose', () => {
    const s = setup({ phase: 'play' });
    s.angle(0); s.angle(30); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
    s.setOrientation('portrait-primary');
    s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
  });
  it('without requestPermission (Android) permission counts as granted', async () => {
    const s = setup();
    expect(s.t.permission()).toBe('granted');
    expect(await s.t.request()).toBe(true);
  });
  it('iOS: needed until granted, a refusal reports denied', async () => {
    const s = setup({ permission: 'denied' });
    expect(s.t.permission()).toBe('needed');
    expect(await s.t.request()).toBe(false);
    expect(s.t.permission()).toBe('denied');
    expect(s.states).toEqual(['denied']);
  });
  it('iOS: consent reports granted', async () => {
    const s = setup({ permission: 'granted' });
    expect(await s.t.request()).toBe(true);
    expect(s.states).toEqual(['granted']);
  });
  it('pause → resume: events during the pause do not count, the first one after it is the zero', () => {
    const s = setup({ phase: 'play' });
    s.angle(0); s.t.poll();
    s.setPhase('paused'); s.t.poll();
    s.angle(40);                       // device is held differently during the pause
    s.setPhase('play'); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.angle(42); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);  // 42 is now the zero
    s.angle(57); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
  });
  it('focus lost and back without visibilitychange: the next event is the zero', () => {
    const s = setup({ phase: 'play' });
    s.angle(0); s.angle(10);
    s.focus();
    s.angle(50); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.angle(65); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
  });
  it('rotation: the event arrives first with the new orientation, then poll', () => {
    const s = setup({ phase: 'play' });
    s.raw(30, 0); s.t.poll();          // landscape: beta 30 is the zero
    s.setOrientation('portrait-primary');
    s.raw(0, 0);                       // portrait, gamma 0 (pose steady)
    s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.raw(0, 0); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
  });
  it('rotation: poll first, then the first event of the new orientation is the zero', () => {
    const s = setup({ phase: 'play' });
    s.raw(30, 0); s.t.poll();
    s.setOrientation('portrait-primary');
    s.t.poll();
    s.raw(0, 0); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.raw(0, 20); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
  });
  it('tournament: the sensor drives only the tilt side; two tilt sides keep tilt like production', () => {
    const s = setup({ devs: ['touch', 'tilt'], phase: 'play', tournament: true });
    s.sources.touch[0].axis = 0.4;
    s.angle(0); s.angle(30); s.t.poll();
    expect(s.sources.touch[0].axis).toBe(0.4);
    expect(s.inputs[0].axis).toBe(0);
    expect(s.inputs[1].axis).toBe(1);
    const c = setup({ devs: ['tilt', 'tilt'], phase: 'play', tournament: true });
    c.angle(0); c.angle(30); c.t.poll();
    expect(c.inputs[0].axis).toBe(1);
    expect(c.inputs[1].axis).toBe(1);
  });
});


describe('tilt sensitivity', () => {
  it('default 5 preserves the complete legacy curve exactly', () => {
    expect(tiltFullDeg(5)).toBe(15);
    for (let angle = -50; angle <= 50; angle += 0.25) {
      expect(tiltAxis(angle, 0, tiltFullDeg(5))).toBe(tiltAxis(angle, 0));
    }
  });
  it('all ten values preserve deadzone/sign/saturation and strictly increase response', () => {
    let previous = 0;
    for (let sensitivity = 1; sensitivity <= 10; sensitivity++) {
      const full = tiltFullDeg(sensitivity), axis = tiltAxis(6, 0, full);
      expect(axis).toBeGreaterThan(previous);
      expect(tiltAxis(-6, 0, full)).toBe(-axis);
      expect(tiltAxis(2.9, 0, full)).toBe(0);
      expect(tiltAxis(-2.9, 0, full)).toBe(0);
      expect(tiltAxis(full, 0, full)).toBe(1);
      expect(tiltAxis(-100, 0, full)).toBe(-1);
      previous = axis;
    }
    expect(tiltFullDeg(1)).toBe(63);
    expect(tiltFullDeg(10)).toBe(9);
  });
  it('the existing adapter reads changes live, including after a pause', () => {
    const s = setup({ phase: 'play' });
    s.angle(20); s.angle(29); s.t.poll();
    expect(s.inputs[0].axis).toBe(0.5);
    s.setSensitivity(10); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
    s.setPhase('paused'); s.t.poll(); s.setSensitivity(1);
    s.setPhase('play'); s.t.poll(); s.angle(20); s.angle(29); s.t.poll();
    expect(s.inputs[0].axis).toBe(0.1);
  });
});
