import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMenuSceneLayout, homeScale, WOBBLE_FLOOR } from '../../../src/app/menu-scene-layout';
import { homeTarget, HOME_BLOB_X } from '../../../src/game/camera';
import { uiScale } from '../../../src/config/ui-scale';

/** Records observers so a test can fire a resize by hand. */
class FakeResizeObserver {
  static all: FakeResizeObserver[] = [];
  targets = new Set<unknown>();
  constructor(private cb: () => void) { FakeResizeObserver.all.push(this); }
  observe(el: unknown): void { this.targets.add(el); }
  disconnect(): void { this.targets.clear(); }
  fire(): void { this.cb(); }
}

let reads: number;
let box: { width: number; height: number; left: number; top: number };
let canvas: HTMLCanvasElement;
const makeCanvas = () => ({ getBoundingClientRect: () => { reads++; return { ...box }; } }) as unknown as HTMLCanvasElement;

beforeEach(() => {
  reads = 0;
  box = { width: 800, height: 600, left: 0, top: 0 };
  FakeResizeObserver.all = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  const empty = { dataset: {}, children: [], getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0 }), getAnimations: () => [], style: { getPropertyValue: () => '', setProperty: () => {}, removeProperty: () => {} } };
  vi.stubGlobal('document', { addEventListener: () => {}, querySelector: () => empty });
  canvas = makeCanvas();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('menu scene layout canvas rect', () => {
  it('reads the canvas rect once for repeated frames', () => {
    const layout = createMenuSceneLayout(() => canvas, () => {});
    for (let i = 0; i < 5; i++) layout.ball('m-step1', 100);
    expect(reads).toBe(1);
  });

  it('reads again after a resize of the canvas', () => {
    const layout = createMenuSceneLayout(() => canvas, () => {});
    layout.ball('m-step1', 100);
    box = { width: 400, height: 700, left: 0, top: 0 };
    FakeResizeObserver.all.forEach(o => { if (o.targets.has(canvas)) o.fire(); });
    layout.ball('m-step1', 100);
    expect(reads).toBe(2);
  });

  it('reads again after invalidate (window resize or pixel ratio change)', () => {
    const layout = createMenuSceneLayout(() => canvas, () => {});
    layout.ball('m-step1', 100);
    layout.invalidate();
    layout.ball('m-step1', 100);
    expect(reads).toBe(2);
  });

  it('reads again when the canvas element is replaced', () => {
    const layout = createMenuSceneLayout(() => canvas, () => {});
    layout.ball('m-step1', 100);
    canvas = makeCanvas();
    layout.ball('m-step1', 100);
    expect(reads).toBe(2);
  });
});

describe('wardrobe viewport (#1122)', () => {
  const rectOf = (left: number, top: number, right: number, bottom: number) => ({ getBoundingClientRect: () => ({ left, top, right, bottom }), getAnimations: () => [] });
  const place = (panel: ReturnType<typeof rectOf>, ribbon: ReturnType<typeof rectOf>) => {
    const parts: Record<string, unknown> = { '#cardwrap': panel, '.cardwrap > .ptitle': ribbon };
    vi.stubGlobal('document', { addEventListener: () => {}, querySelector: (s: string) => parts[s] ?? null });
  };
  /** The upright sheet (#2934): its top edge, the arrow 22px above it, and whether it is pulled up. */
  const sheet = (top: number, height: number, tall: boolean) => {
    const flags = (...on: string[]) => ({ classList: { contains: (name: string) => on.includes(name) } });
    const parts: Record<string, unknown> = { '#cardwrap': { ...rectOf(0, top, 390, height), ...flags() }, '#inv-pull': rectOf(163, top - 22, 227, top + 22), '#m-inventory': flags(...tall ? ['inv-tall'] : []) };
    vi.stubGlobal('document', { addEventListener: () => {}, querySelector: (s: string) => parts[s] ?? null });
  };
  it('portrait: the free scene reaches from the top edge to the arrow on the sheet, at both heights', () => {
    box = { width: 390, height: 844, left: 0, top: 0 };
    const layout = createMenuSceneLayout(() => canvas, () => {});
    sheet(276, 844, false);
    expect(layout.wardrobe().scene).toEqual({ left: -2, top: -4, right: 392, bottom: 256 });
    layout.invalidate(); sheet(131, 844, true);
    expect(layout.wardrobe().scene.bottom).toBe(111);
  });
  it('portrait: the pulled-up sheet of a short phone covers the figure, which keeps its place', () => {
    box = { width: 320, height: 568, left: 0, top: 0 };
    const layout = createMenuSceneLayout(() => canvas, () => {});
    sheet(186, 568, false);
    const lowered = layout.wardrobe();
    layout.invalidate(); sheet(26, 568, true);
    expect(layout.wardrobe()).toEqual(lowered);
  });
  it('landscape: the free scene is the area left of the side panel', () => {
    box = { width: 844, height: 390, left: 0, top: 0 };
    place(rectOf(481, 36, 844, 390), rectOf(550, 14, 740, 58));
    const layout = createMenuSceneLayout(() => canvas, () => {});
    expect(layout.wardrobe().scene).toEqual({ left: 0, top: 8, right: 481, bottom: 390 - 8 });
  });
  // CSS counts a square window as upright (`orientation:portrait`), so the figure must stand above the sheet there, too (#2934).
  it.each([[799, 800, true], [800, 800, true], [801, 800, false]])('%ix%i uses the same form as the styles', (width, height, upright) => {
    box = { width, height, left: 0, top: 0 };
    const layout = createMenuSceneLayout(() => canvas, () => {});
    sheet(300, height, false);
    expect(layout.wardrobe().scene.bottom).toBe(upright ? 280 : height - 8);
  });
});

describe('menu scene layout home stage', () => {
  /** A DOM stub whose quick row has the given rect; every other element is empty. */
  const stubDom = (quick: { top: number; bottom: number }) => {
    const el = (r: { left: number; top: number; right: number; bottom: number }) => ({ dataset: {}, children: [], getBoundingClientRect: () => r, getAnimations: () => [], style: { getPropertyValue: () => '', setProperty: () => {}, removeProperty: () => {} } });
    const empty = el({ left: 0, top: 0, right: 0, bottom: 0 });
    vi.stubGlobal('document', { addEventListener: () => {}, querySelector: (s: string) => s === '#m-step1 .home-quick' ? el({ left: 0, top: quick.top, right: 800, bottom: quick.bottom }) : empty });
  };

  it('does not keep a fallback read before the home chrome has boxes', () => {
    const layout = createMenuSceneLayout(() => canvas, () => {});
    stubDom({ top: 0, bottom: 0 });
    expect(layout.home().stage.bottom, 'hidden: fallback of 70% of the canvas').toBe(600 * 0.7);
    stubDom({ top: 500, bottom: 540 });
    expect(layout.home().stage.bottom, 'visible: just above the quick row').toBe(500 - 8);
  });

  it('keeps the stage once the quick row has a box', () => {
    const layout = createMenuSceneLayout(() => canvas, () => {});
    stubDom({ top: 500, bottom: 540 });
    const first = layout.home();
    stubDom({ top: 300, bottom: 340 });
    expect(layout.home()).toBe(first);
  });
});

it('measures the real home stage while a card hides Home, then restores visibility', () => {
  const home = { hidden: true }, brandHost = { hidden: true };
  const empty = { dataset: {}, children: [], getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0 }), getAnimations: () => [], style: { getPropertyValue: () => '', setProperty: () => {}, removeProperty: () => {} } };
  const parts: Record<string, unknown> = {
    '#m-step1': home, '#m-brand': brandHost, '#menu': empty,
    '#m-brand .menu-brand': { getBoundingClientRect: () => ({ left: 0, top: 30, right: 800, bottom: brandHost.hidden ? 30 : 170 }) },
    '#m-step1 .home-quick': { getBoundingClientRect: () => ({ left: 0, top: home.hidden ? 0 : 500, right: 800, bottom: home.hidden ? 0 : 540 }) },
  };
  vi.stubGlobal('document', { addEventListener: () => {}, querySelector: (s: string) => parts[s] ?? empty });
  const layout = createMenuSceneLayout(() => canvas, () => {});
  expect(layout.home().stage).toEqual({ left: 0, top: 174, right: 800, bottom: 492 });
  expect(home.hidden).toBe(true);
  expect(brandHost.hidden).toBe(true);
});

it('reads a hidden home once per layout, so menu frames wake no hidden observer (main-menu render)', () => {
  // The main menu, dialogs and dropdowns observe `hidden`: each write queues a record and a main-menu render().
  const writes: string[] = [];
  const host = (name: string) => {
    let hidden = true;
    return { get hidden() { return hidden; }, set hidden(v: boolean) { writes.push(`${name}=${v}`); hidden = v; } };
  };
  const home = host('home'), brandHost = host('brand');
  const empty = { dataset: {}, children: [], getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0 }), getAnimations: () => [], style: { getPropertyValue: () => '', setProperty: () => {}, removeProperty: () => {} } };
  const parts: Record<string, unknown> = {
    '#m-step1': home, '#m-brand': brandHost, '#menu': empty,
    '#m-brand .menu-brand': { getBoundingClientRect: () => ({ left: 0, top: 30, right: 800, bottom: brandHost.hidden ? 30 : 170 }) },
    '#m-step1 .home-quick': { getBoundingClientRect: () => ({ left: 0, top: home.hidden ? 0 : 500, right: 800, bottom: home.hidden ? 0 : 540 }) },
    // A layout whose nav has no box even when shown (a narrow phone row): the placement is never "complete".
    '#m-step1 .home-nav': empty,
  };
  vi.stubGlobal('document', { addEventListener: () => {}, querySelector: (s: string) => parts[s] ?? empty });
  const layout = createMenuSceneLayout(() => canvas, () => {});
  layout.ball('m-quests-screen', 100);
  const probe = writes.length;
  expect(probe, 'one read unhides and restores both hosts').toBe(4);
  for (let frame = 0; frame < 5; frame++) { layout.ball('m-quests-screen', 100); layout.home(); }
  expect(writes.length, 'later frames write nothing').toBe(probe);
  layout.invalidate();
  layout.ball('m-quests-screen', 100);
  expect(writes.length, 'a new layout reads once more').toBe(probe + 4);
  expect([home.hidden, brandHost.hidden]).toEqual([true, true]);
});

describe('layout observer (#2584)', () => {
  const rectOf = (get: () => { left: number; top: number; right: number; bottom: number }) => ({ getBoundingClientRect: get, getAnimations: () => [] });
  const fire = () => FakeResizeObserver.all.forEach(o => { if (!o.targets.has(canvas)) o.fire(); });
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', { setTimeout: globalThis.setTimeout.bind(globalThis) }); });
  afterEach(() => { vi.useRealTimers(); });

  it('reports a changed layout in a task after the callback, not inside it', () => {
    let panelLeft = 400;
    const parts: Record<string, unknown> = { '#cardwrap': rectOf(() => ({ left: panelLeft, top: 0, right: 800, bottom: 600 })), '.cardwrap > .ptitle': rectOf(() => ({ left: 0, top: 0, right: 0, bottom: 0 })) };
    vi.stubGlobal('document', { addEventListener: () => {}, querySelector: (s: string) => parts[s] ?? null });
    const changed = vi.fn();
    const layout = createMenuSceneLayout(() => canvas, changed);
    layout.wardrobe();
    panelLeft = 300;
    fire();
    expect(changed).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('leaves the camera alone when the shown home keeps the layout the resize handler settled', () => {
    const still = (top: number, bottom: number) => ({ getBoundingClientRect: () => ({ left: 0, top, right: 400, bottom }), getAnimations: () => [], style: { getPropertyValue: () => '', setProperty: () => {}, removeProperty: () => {} }, hidden: false });
    let quickTop = 500;
    const parts: Record<string, unknown> = { '#m-brand .menu-brand': still(10, 120), '#m-step1 .home-quick': { ...still(0, 0), getBoundingClientRect: () => ({ left: 0, top: quickTop, right: 400, bottom: quickTop + 48 }) }, '#menu': still(0, 600), '#m-step1': still(0, 600) };
    vi.stubGlobal('document', { addEventListener: () => {}, querySelector: (s: string) => parts[s] ?? null });
    const changed = vi.fn();
    const layout = createMenuSceneLayout(() => canvas, changed);
    layout.home();
    fire();
    vi.runAllTimers();
    expect(changed).not.toHaveBeenCalled();
    quickTop = 450;
    fire();
    vi.runAllTimers();
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

describe('signpost on the home (#3083)', () => {
  type Box = { left: number; top: number; right: number; bottom: number };
  /** A 1600x800 home at menu factor 1 with a signpost of 256x232; `flags` are those of the seasons. */
  function home(o: { sign?: boolean; flags?: Box[] } = {}) {
    box = { width: 1600, height: 800, left: 0, top: 0 };
    const none: Box = { left: 0, top: 0, right: 0, bottom: 0 }, classes = new Set<string>(), focused: string[] = [];
    const flagData: { room?: string } = {};
    let flags = o.flags ?? [], sign = o.sign ?? true;
    const style = () => { const s: Record<string, unknown> = { getPropertyValue: () => '', setProperty: (k: string, v: string) => { s[k] = v; }, removeProperty: () => {} }; return s; };
    const el = (id: string, get: () => Box) => ({ id, hidden: false, style: style(), getBoundingClientRect: get, getAnimations: () => [], focus: () => { focused.push(id); }, closest: (s: string) => s === '#m-sign' && id.startsWith('m-sign') ? {} : null,
      classList: { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); } } });
    const parts: Record<string, ReturnType<typeof el>> = {
      '#menu': el('menu', () => none), '#m-step1': el('m-step1', () => none), '#m-brand .menu-brand': el('brand', () => ({ left: 0, top: 60, right: 1600, bottom: 215 })),
      '#m-step1 .home-top': el('top', () => ({ left: 12, top: 12, right: 1588, bottom: 48 })), '#m-step1 .home-quick': el('quick', () => ({ left: 730, top: 620, right: 870, bottom: 672 })),
      '#m-step1 .home-nav': el('nav', () => ({ left: 510, top: 696, right: 1090, bottom: 776 })), '#m-step1 .week-flags': Object.assign(el('flags', () => flags.at(-1) ?? none), { dataset: flagData, children: { [Symbol.iterator]: () => flags.map(box => el('flag', () => box))[Symbol.iterator]() } }),
      '#m-sign': el('m-sign', () => sign ? { left: 0, top: 0, right: 256, bottom: 232 } : none), '#m-event': el('m-event', () => none), '#m-sign-event': el('m-sign-event', () => none), '#m-playbig': el('m-playbig', () => none),
    };
    const heard: Record<string, (e: { target: unknown }) => void> = {};
    const doc = { body: {}, addEventListener: (type: string, fn: (e: { target: unknown }) => void) => { heard[type] = fn; }, activeElement: null as unknown, querySelector: (s: string) => parts[s] ?? null, querySelectorAll: () => [] };
    vi.stubGlobal('document', doc);
    const layout = createMenuSceneLayout(() => canvas, () => {});
    return { layout, parts, classes, focused, doc, heard, flagData, setFlags: (...next: Box[]) => { flags = next; layout.invalidate(); }, setSign: (next: boolean) => { sign = next; layout.invalidate(); } };
  }
  const WALL: Box = { left: 0, top: 0, right: 800, bottom: 800 };

  it('keeps the season flags that end above the umbrella, and always the first one (#3309)', () => {
    const to = (bottom: number): Box => ({ left: 0, top: bottom - 40, right: 200, bottom }), { layout, flagData, setFlags } = home({ flags: [to(100), to(150), to(700)] });
    const room = () => { layout.home(); return flagData.room; };
    expect(room()).toBe('2');
    setFlags(to(100), to(600), to(700)); expect(room()).toBe('1');
    setFlags(to(600), to(700)); expect(room()).toBe('1');
    setFlags(to(100), to(120), to(150)); expect(room()).toBeUndefined();
    setFlags(to(700)); expect(room()).toBeUndefined();
  });

  it('places it and lets it replace the event button', () => {
    const { layout, parts, classes } = home();
    layout.home();
    expect(classes.has('has-sign')).toBe(true);
    const { style } = parts['#m-sign'];
    expect(Number.parseFloat(style.left as string)).toBeGreaterThan(0.118 * 1600);
    expect(Number.parseFloat(style.top as string)).toBeGreaterThan(48);
    expect(style['--sign-zoom']).toBe('1');
  });
  it('shows the event button again when something takes the room, and back', () => {
    const { layout, classes, setFlags, setSign } = home({ flags: [WALL] });
    layout.home(); expect(classes.has('has-sign')).toBe(false);
    setFlags({ left: 0, top: 0, right: 0, bottom: 0 }); layout.home(); expect(classes.has('has-sign')).toBe(true);
    setSign(false); layout.home(); expect(classes.has('has-sign'), 'no board, no signpost').toBe(false);
  });
  it('moves the focus also when the browser already dropped it from the hidden control', () => {
    const { layout, parts, focused, doc, heard, setFlags } = home();
    layout.home();
    heard.focusin({ target: parts['#m-sign-event'] }); doc.activeElement = doc.body;
    setFlags(WALL); layout.home();
    expect(focused).toEqual(['m-event']);
    const other = home(); other.layout.home();
    other.heard.focusin({ target: { id: 'm-playbig', closest: () => null } }); other.doc.activeElement = other.doc.body;
    other.setFlags(WALL); other.layout.home();
    expect(other.focused, 'another control had the focus').toEqual([]);
  });
  it('leaves the focus alone after a press on the empty beach, but not after one on the control itself', () => {
    const at = (on: boolean) => {
      const h = home(), board = Object.assign(h.parts['#m-sign-event']!, { contains: () => on });
      h.layout.home();
      h.heard.focusin({ target: board }); h.heard.pointerdown({ target: {} }); h.doc.activeElement = h.doc.body;
      h.setFlags(WALL); h.layout.home();
      return h.focused;
    };
    expect(at(false)).toEqual([]);
    expect(at(true)).toEqual(['m-event']);
  });
  it('moves the focus between the board and the event button', () => {
    const { layout, parts, focused, doc, setFlags } = home();
    doc.activeElement = parts['#m-event']; layout.home();
    expect(focused).toEqual(['m-sign-event']);
    doc.activeElement = parts['#m-sign-event']; setFlags(WALL); layout.home();
    expect(focused).toEqual(['m-sign-event', 'm-event']);
  });
  it('leaves the ball where it lies without the signpost', () => {
    const place = (sign: boolean) => home({ sign }).layout.ball('m-step1', HOME_BLOB_X);
    expect(place(true)).toEqual(place(false));
  });
});

describe('home factor and the wobble floor (#2584)', () => {
  // Brand bottom and the room under the quick row at factor 1, in window pixels: what the game measures on the home of a 1280x800 window.
  const brandBottom = 150, quickBelow = 170;
  const wobble = (f: number, w: number, h: number) => {
    const top = brandBottom * f + 4, bottom = h - quickBelow * f - 8;
    return homeTarget(HOME_BLOB_X, { width: w, height: h, stage: { left: 0, top: Math.min(top, bottom - 80), right: w, bottom } }).zoom;
  };
  it.each([[1280, 800], [1920, 1080], [2560, 1440], [3840, 2160]])('at %ix%i the wobble keeps %s of its factor 1 size', (w, h) => {
    const k = uiScale(w, h), f = homeScale(k, { width: w, height: h }, brandBottom, quickBelow);
    expect(f).toBeGreaterThanOrEqual(1);
    expect(f).toBeLessThanOrEqual(k);
    expect(wobble(f, w, h)).toBeGreaterThanOrEqual(WOBBLE_FLOOR * wobble(1, w, h) - 1e-9);
    // Not lower than needed: a bigger factor would break the floor, unless the full factor already holds.
    if (f < k) expect(wobble(Math.min(k, f + 0.01), w, h)).toBeLessThan(WOBBLE_FLOOR * wobble(1, w, h) + 1e-3);
  });
  it('keeps the menu factor when the wobble does not shrink below the floor', () => {
    expect(homeScale(1.2, { width: 1280, height: 800 }, 10, 10)).toBe(1.2);
  });
});

describe('the stage above the PLAY panel (#3084)', () => {
  type R = [left: number, top: number, right: number, bottom: number];
  const part = (r: R, hidden = false) => ({ hidden, style: { getPropertyValue: () => '', setProperty() {}, removeProperty() {} }, getAnimations: () => [],
    getBoundingClientRect: () => ({ left: r[0], top: r[1], right: r[2], bottom: r[3], width: r[2] - r[0], height: r[3] - r[1] }) });
  /** A home with its panel; `open` can change between two reads, as the router changes it. */
  const homeWith = (size: [number, number], o: { brand: R; top: R; quick: R; nav: R; board: R }) => {
    box = { width: size[0], height: size[1], left: 0, top: 0 };
    const panel = part([0, 0, ...size], true);
    const parts: Record<string, unknown> = { '#menu': part([0, 0, ...size]), '#m-step1': part([0, 0, ...size]), '#m-brand': part(o.brand), '#m-brand .menu-brand': part(o.brand), '#m-step1 .home-top': part(o.top),
      '#m-step1 .home-quick': part(o.quick), '#m-step1 .home-nav': part(o.nav), '#m-sub': panel, '#m-sub .play-board': part(o.board) };
    vi.stubGlobal('document', { addEventListener() {}, querySelector: (q: string) => parts[q] ?? null });
    return { panel, layout: createMenuSceneLayout(() => canvas, () => {}) };
  };
  const PHONE = { brand: [60, 70, 330, 200], top: [12, 12, 378, 60], quick: [40, 640, 350, 734], nav: [0, 772, 390, 844], board: [12, 478, 378, 748] } satisfies Record<string, R>;
  const LOW = { brand: [250, 6, 590, 80], top: [12, 12, 832, 60], quick: [200, 277, 640, 318], nav: [0, 334, 844, 390], board: [122, 150, 722, 316] } satisfies Record<string, R>;

  it('ends at the top edge of the panel, below the top row of an upright phone', () => {
    const { panel, layout } = homeWith([390, 844], PHONE), alone = layout.home().stage;
    panel.hidden = false;
    const over = layout.home().stage;
    expect(over.bottom).toBe(478);
    expect(over.top).toBeGreaterThanOrEqual(60);
    expect(over.bottom - over.top).toBeLessThanOrEqual(alone.bottom - alone.top);   // the wobble never grows when the panel opens
    panel.hidden = true;
    expect(layout.home().stage).toEqual(alone);
  });
  it('uses the height beside the top row in a low window, so the wobble stays readable', () => {
    const { panel, layout } = homeWith([844, 390], LOW);
    panel.hidden = false;
    expect(layout.home().stage).toMatchObject({ top: 4, bottom: 150 });
  });
  it('places the ball for the panel and for the home on its own', () => {
    const { panel, layout } = homeWith([390, 844], PHONE), alone = layout.ball('m-step1', HOME_BLOB_X);
    panel.hidden = false;
    const over = layout.ball('m-step1', HOME_BLOB_X);
    expect(over).not.toEqual(alone);
    panel.hidden = true;
    expect(layout.ball('m-step1', HOME_BLOB_X)).toEqual(alone);
  });
});
