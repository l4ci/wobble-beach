import { describe, expect, it, vi } from 'vitest';
import { createTilt, tiltAngle, tiltAxis, tiltFullDeg, type TiltSource } from '../../../src/input/tilt';
import { newPlayerInput, type InputHost } from '../../../src/input/types';
import type { Device } from '../../../src/config/types';

describe('tiltAxis', () => {
  it('liegt in der Totzone bei 0', () => {
    expect(tiltAxis(2.9, 0)).toBe(0);
    expect(tiltAxis(-2.9, 0)).toBe(0);
  });
  it('erreicht ±1 ab Vollausschlag und bleibt darüber begrenzt', () => {
    expect(tiltAxis(15, 0)).toBe(1);
    expect(tiltAxis(-40, 0)).toBe(-1);
  });
  it('9° liegt linear zwischen Totzone und Vollausschlag (0,5)', () => {
    expect(tiltAxis(9, 0)).toBeCloseTo(0.5, 5);
  });
  it('Neutrallage verschiebt die Null', () => {
    expect(tiltAxis(30, 30)).toBe(0);
    expect(tiltAxis(45, 30)).toBe(1);
    expect(tiltAxis(15, 30)).toBe(-1);
  });
});

describe('tiltAngle', () => {
  const e = { beta: 10, gamma: -20 };
  it('Querformat nutzt beta, secondary dreht das Vorzeichen', () => {
    expect(tiltAngle(e, 'landscape-primary')).toBe(10);
    expect(tiltAngle(e, 'landscape-secondary')).toBe(-10);
  });
  it('Hochformat nutzt gamma, secondary dreht das Vorzeichen', () => {
    expect(tiltAngle(e, 'portrait-primary')).toBe(-20);
    expect(tiltAngle(e, 'portrait-secondary')).toBe(20);
  });
  it('fehlende Werte ergeben null', () => {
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
    env: { devs, isBot: (i: number) => !opts.tournament && i === 1, twoHumans: () => !!opts.tournament, localCoop: () => false },
    tiltSensitivity: () => sensitivity,
    menuOpen: () => false,
    phase: () => phase,
  } as unknown as InputHost;
  const inputs: [ReturnType<typeof newPlayerInput>, ReturnType<typeof newPlayerInput>] = [newPlayerInput(), newPlayerInput()];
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
  const t = createTilt({ host, inputs }, source, s => states.push(s));
  return {
    t, inputs, states, requestPermission,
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
  it('die erste Haltung ist die Neutrallage; axis wird erst im poll gesetzt', () => {
    const s = setup({ phase: 'play' });
    s.angle(20);                       // Neutrallage
    s.angle(35);                       // +15° → voll rechts
    expect(s.inputs[0].axis).toBe(0);  // noch kein poll
    s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
    s.angle(5);
    s.t.poll();
    expect(s.inputs[0].axis).toBe(-1);
  });
  it('poll fasst Seiten ohne Tilt-Gerät nicht an', () => {
    const s = setup({ devs: ['wasd', 'tilt'], phase: 'play' });
    s.inputs[0].axis = 0.4;            // z. B. Touch-Stick/Tastatur
    s.angle(0); s.angle(30); s.t.poll();
    expect(s.inputs[0].axis).toBe(0.4);
    expect(s.t.has(0)).toBe(false);
  });
  it('Phasenwechsel nach countdown setzt die Neutrallage auf die aktuelle Haltung', () => {
    const s = setup({ phase: 'menu' });
    s.angle(0); s.t.poll();
    s.angle(30);                       // Haltung beim Start
    s.setPhase('countdown'); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.angle(45); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
  });
  it('visibilitychange: ein Ereignis vor der Rückkehr zählt nicht, das erste danach ist die Null', () => {
    const s = setup({ phase: 'play' });
    s.angle(0);
    s.angle(80);                       // Winkel vor der Rückkehr
    s.show();
    s.t.poll();
    expect(s.inputs[0].axis).toBe(0);  // kein Winkel seit Rückkehr
    s.angle(10);                       // erste Haltung danach = Null
    s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.angle(25); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
  });
  it('recalibrate macht die letzte Haltung zur Null', () => {
    const s = setup({ phase: 'play' });
    s.angle(0); s.angle(40);
    s.t.recalibrate();
    s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
  });
  it('Ausrichtungswechsel setzt die Neutrallage zurück', () => {
    const s = setup({ phase: 'play' });
    s.angle(0); s.angle(30); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
    s.setOrientation('portrait-primary');
    s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
  });
  it('ohne requestPermission (Android) gilt die Berechtigung als erteilt', async () => {
    const s = setup();
    expect(s.t.permission()).toBe('granted');
    expect(await s.t.request()).toBe(true);
  });
  it('iOS: needed bis zur Freigabe, Ablehnung meldet denied', async () => {
    const s = setup({ permission: 'denied' });
    expect(s.t.permission()).toBe('needed');
    expect(await s.t.request()).toBe(false);
    expect(s.t.permission()).toBe('denied');
    expect(s.states).toEqual(['denied']);
  });
  it('iOS: Zusage meldet granted', async () => {
    const s = setup({ permission: 'granted' });
    expect(await s.t.request()).toBe(true);
    expect(s.states).toEqual(['granted']);
  });
  it('Pause → Fortsetzen: Ereignisse während der Pause zählen nicht, das erste danach ist die Null', () => {
    const s = setup({ phase: 'play' });
    s.angle(0); s.t.poll();
    s.setPhase('paused'); s.t.poll();
    s.angle(40);                       // Gerät wird in der Pause anders gehalten
    s.setPhase('play'); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.angle(42); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);  // 42 ist jetzt die Null
    s.angle(57); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
  });
  it('Fokus weg und zurück ohne visibilitychange: nächstes Ereignis ist die Null', () => {
    const s = setup({ phase: 'play' });
    s.angle(0); s.angle(10);
    s.focus();
    s.angle(50); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.angle(65); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
  });
  it('Drehung: Ereignis kommt zuerst mit neuer Ausrichtung, dann poll', () => {
    const s = setup({ phase: 'play' });
    s.raw(30, 0); s.t.poll();          // Querformat: beta 30 ist die Null
    s.setOrientation('portrait-primary');
    s.raw(0, 0);                       // Hochformat, gamma 0 (Haltung ruhig)
    s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.raw(0, 0); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
  });
  it('Drehung: poll zuerst, dann das erste Ereignis der neuen Ausrichtung ist die Null', () => {
    const s = setup({ phase: 'play' });
    s.raw(30, 0); s.t.poll();
    s.setOrientation('portrait-primary');
    s.t.poll();
    s.raw(0, 0); s.t.poll();
    expect(s.inputs[0].axis).toBe(0);
    s.raw(0, 20); s.t.poll();
    expect(s.inputs[0].axis).toBe(1);
  });
  it('Turnier: Sensor steuert nur die Tilt-Seite, bei Konflikt nur Seite 1', () => {
    const s = setup({ devs: ['touch', 'tilt'], phase: 'play', tournament: true });
    s.inputs[0].axis = 0.4;
    s.angle(0); s.angle(30); s.t.poll();
    expect(s.inputs[0].axis).toBe(0.4);
    expect(s.inputs[1].axis).toBe(1);
    const c = setup({ devs: ['tilt', 'tilt'], phase: 'play', tournament: true });
    c.angle(0); c.angle(30); c.t.poll();
    expect(c.inputs[0].axis).toBe(1);
    expect(c.inputs[1].axis).toBe(0);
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
