import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TouchLayout } from '../../../src/config/touch-layout';
import { createTouchPlaces } from '../../../src/input/touch-places';
import type { InputHost } from '../../../src/input/types';

afterEach(() => { vi.unstubAllGlobals(); });

/** Elements that draw what the style sheet would: the saved centre when placed, else the standard corner. */
function element(size: number, standard: () => { x: number; y: number }) {
  const classes = new Set<string>(), vars = new Map<string, string>();
  return {
    classes, hidden: false,
    classList: { contains: (n: string) => classes.has(n), toggle: (n: string, on: boolean) => on ? classes.add(n) : classes.delete(n) },
    style: { setProperty: (n: string, v: string) => { vars.set(n, v); } },
    getBoundingClientRect() {
      if (!classes.has('idle')) return { left: 0, top: 0, width: 0, height: 0 };
      const placed = classes.has('tp-placed');
      const c = placed ? { x: parseFloat(vars.get('--tp-x')!), y: parseFloat(vars.get('--tp-y')!) } : standard();
      const w = size * (placed ? Number(vars.get('--tp-k')) : 1);
      return { left: c.x - w / 2, top: c.y - w / 2, width: w, height: w };
    },
  };
}

function setup(layout: TouchLayout, width = 844, height = 390) {
  vi.stubGlobal('innerWidth', width); vi.stubGlobal('innerHeight', height);
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('getComputedStyle', () => ({}));
  const els: Record<string, ReturnType<typeof element>> = { stick: element(170, () => ({ x: 109, y: innerHeight - 66 })), jumpbtn: element(90, () => ({ x: innerWidth - 69, y: innerHeight - 69 })) };
  els.stick!.classes.add('idle'); els.jumpbtn!.classes.add('idle');
  vi.stubGlobal('document', { getElementById: (id: string) => els[id] ?? null, createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } });
  const host = { env: { devs: ['touch', 'touch'], isBot: (i: number) => i === 1, twoHumans: () => false }, touchLayout: () => ({ fixed: true, autoHide: false }), touchJump: () => 'button', touchPlaces: () => layout } as unknown as InputHost;
  const places = createTouchPlaces(host);
  places.sync();
  return { places, els, placed: () => Object.keys(els).filter(id => els[id]!.classes.has('tp-placed')) };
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
    const t = setup({ landscape: { stick: { ...at(80, 80), h: 'r' } }, portrait: {} });
    t.els.jumpbtn!.classes.delete('idle'); t.places.sync();
    expect(t.placed()).toEqual(['stick']);
    t.els.jumpbtn!.classes.add('idle'); t.places.sync();
    expect(t.placed()).toEqual([]);
  });
});
