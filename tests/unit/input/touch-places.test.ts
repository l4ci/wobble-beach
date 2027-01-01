import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TouchLayout } from '../../../src/config/touch-layout';
import { createTouchPlaces } from '../../../src/input/touch-places';
import type { InputHost } from '../../../src/input/types';

afterEach(() => { vi.unstubAllGlobals(); });

/** Elements that draw what the style sheet would: the saved centre when placed, else the standard corner. */
function element(size: number, standard: () => { x: number; y: number }, shownBy = 'idle') {
  const classes = new Set<string>(), vars = new Map<string, string>();
  return {
    classes, hidden: false,
    classList: { contains: (n: string) => classes.has(n), toggle: (n: string, on: boolean) => { if (on) classes.add(n); else classes.delete(n); } },
    style: { setProperty: (n: string, v: string) => { vars.set(n, v); } },
    getBoundingClientRect() {
      if (!classes.has(shownBy)) return { left: 0, top: 0, width: 0, height: 0 };
      const placed = classes.has('tp-placed');
      const c = placed ? { x: parseFloat(vars.get('--tp-x')!), y: parseFloat(vars.get('--tp-y')!) } : standard();
      const w = size * (placed ? Number(vars.get('--tp-k')) : 1);
      return { left: c.x - w / 2, top: c.y - w / 2, width: w, height: w };
    },
  };
}

function setup(layout: TouchLayout, width = 844, height = 390, jump: 'button' | 'stick' = 'button', shown = true) {
  vi.stubGlobal('innerWidth', width); vi.stubGlobal('innerHeight', height);
  const heard: Record<string, () => void> = {};
  vi.stubGlobal('addEventListener', (type: string, run: () => void) => { heard[type] = run; });
  vi.stubGlobal('getComputedStyle', () => ({}));
  const els: Record<string, ReturnType<typeof element>> = { stick: element(170, () => ({ x: 109, y: innerHeight - 66 })), jumpbtn: element(90, () => ({ x: innerWidth - 69, y: innerHeight - 69 })) };
  els.crouchbtn = element(68, () => ({ x: innerWidth - 168, y: innerHeight - 58 }), 'show');
  if (shown) { els.stick!.classes.add('idle'); els.jumpbtn!.classes.add('idle'); }
  vi.stubGlobal('document', { getElementById: (id: string) => els[id] ?? null, createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } });
  const host = { env: { devs: ['touch', 'touch'], isBot: (i: number) => i === 1, twoHumans: () => false }, touchLayout: () => ({ fixed: true, autoHide: false }), touchJump: () => jump, touchPlaces: () => layout } as unknown as InputHost;
  const places = createTouchPlaces(host);
  places.sync();
  return { places, els, heard, placed: () => Object.keys(els).filter(id => els[id]!.classes.has('tp-placed')) };
}

const at = (x: number, y: number) => ({ h: 'r' as const, v: 'b' as const, x, y, s: 100, o: 100 });

describe('saved places on the screen (#3247)', () => {
  it('stands each control at its saved place while they are free', () => {
    const t = setup({ landscape: { jump: at(300, 100), stick: { ...at(100, 100), h: 'l' } }, portrait: {} });
    expect(t.placed()).toEqual(['stick', 'jumpbtn']);
  });

  it('shows the standard places when a smaller window pushes two saved ones together, and keeps the data', () => {
    const layout: TouchLayout = { landscape: {}, portrait: { stick: { ...at(100, 100), h: 'l' }, jump: at(100, 100) } };
    expect(setup(layout, 600, 700).placed()).toEqual(['stick', 'jumpbtn']);
    expect(setup(layout, 260, 700).placed()).toEqual([]);
    expect(layout.portrait.jump).toEqual(at(100, 100));
  });

  it('also when a saved control covers one at its standard place', () => {
    expect(setup({ landscape: { stick: { ...at(80, 80), h: 'r' } }, portrait: {} }).placed()).toEqual([]);
  });

  it('checks again when a control appears', () => {
    const t = setup({ landscape: { stick: { ...at(230, 58), h: 'r' } }, portrait: {} });   // beside the jump button, on the crouch button
    expect(t.placed()).toEqual(['stick']);
    t.els.crouchbtn!.classes.add('show'); t.places.sync();
    expect(t.placed()).toEqual([]);
  });
});

describe('taps before the controls are shown, as under the start hint (#3247)', () => {
  const empty: TouchLayout = { landscape: {}, portrait: {} };
  it('counts where a hidden control will stand, and leaves it hidden', () => {
    const t = setup(empty, 844, 390, 'button', false);
    expect(t.places.hit(109, 324)).toBe('move');
    expect(t.places.hit(775, 321)).toBe('jump');
    expect(t.places.hit(420, 200)).toBeNull();
    expect([...t.els.stick!.classes, ...t.els.jumpbtn!.classes]).toEqual([]);
  });

  it('counts at a saved place', () => {
    const t = setup({ landscape: { jump: at(300, 100) }, portrait: {} }, 844, 390, 'button', false);
    expect(t.places.hit(544, 290)).toBe('jump');
    expect(t.places.hit(775, 321)).toBeNull();
  });

  it('has no jump button with the cross', () => {
    expect(setup(empty, 844, 390, 'stick', false).places.hit(775, 321)).toBeNull();
  });
});

describe('the owner of a tap (#3247)', () => {
  it('also names Crouch, with 10px beside it, only while it is shown', () => {
    const t = setup({ landscape: {}, portrait: {} });
    expect(t.places.owner(676, 332)).toBeNull();
    t.els.crouchbtn!.classes.add('show');
    expect(t.places.owner(676, 332)).toBe('crouch');
    expect(t.places.owner(633, 332)).toBe('crouch');
    expect(t.places.hit(676, 332)).toBeNull();
    expect(t.places.owner(775, 321)).toBe('jump');
  });
});

it('reads the safe areas again after a half turn, which resizes nothing (#3247)', () => {
  const layout: TouchLayout = { landscape: { jump: at(300, 100) }, portrait: {} };
  const t = setup(layout);
  t.els.jumpbtn!.classes.delete('tp-placed');
  t.places.sync();
  expect(t.placed()).toEqual([]);
  t.heard.orientationchange!();
  t.places.sync();
  expect(t.placed()).toEqual(['jumpbtn']);
});
