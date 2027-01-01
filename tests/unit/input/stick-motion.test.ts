import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TouchJump } from '../../../src/config/types';
import { createSticks } from '../../../src/input/stick';
import { mkSide, newSourceInputs, type InputCore, type InputHost } from '../../../src/input/types';

// DOM boundary: the input collector writes styles/classes and appends a jump effect.
function element(): HTMLElement {
  const classes = new Set<string>();
  return {
    style: {}, remove() {},
    classList: {
      add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name),
      toggle: (name: string, on: boolean) => on ? classes.add(name) : classes.delete(name),
      contains: (name: string) => classes.has(name),
    },
  } as unknown as HTMLElement;
}

function setup(mode: TouchJump, bounds = { left: 0, top: 0, width: 800, height: 600 }, fixed = false, two = false, autoHide = false) {
  vi.useFakeTimers();
  const effects: HTMLElement[] = [];
  vi.stubGlobal('document', { createElement: element, body: { appendChild(el: HTMLElement) { effects.push(el); } } });
  const core: InputCore = {
    host: { env: { twoHumans: () => two }, touchJump: () => mode, touchLayout: () => ({ fixed, autoHide }), canvas: { getBoundingClientRect: () => bounds } } as unknown as InputHost,
    sources: newSourceInputs(), resetSource: {}, sides: [mkSide(), mkSide()],
    sticks: [element(), element()], knobs: [element(), element()],
  };
  const sticks = createSticks(core);
  const at = (x: number, y: number) => ({ pointerId: 1, clientX: x, clientY: y }) as PointerEvent;
  return { core, sticks, at, effects };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('touch stick travel and jump stay unchanged (#227)', () => {
  it('places stick and effects locally while preserving 51 client-pixel travel (#294)', () => {
    const { core, sticks, at, effects } = setup('stick', { left: 100, top: 70, width: 800, height: 600 }, false, true);
    sticks.beginStick(0, at(300, 470));
    expect(core.sticks[0].style).toMatchObject({ left: '200px', top: '400px' });
    sticks.stickMove(0, at(400, 439));
    expect(core.sources.touch[0]).toMatchObject({ axis: 1, jumpPressed: true });
    expect(core.sticks[0].style.left).toBe('249px');
    expect(effects[0].style).toMatchObject({ left: '300px', top: '369px' });
  });

  it.each([0, 1])('keeps independent 51px axes and jump/re-arm thresholds on side %i', si => {
    const { core, sticks, at } = setup('stick', undefined, false, true);   // two people keep the round stick (#3247)
    const input = core.sources.touch[si], knob = core.knobs[si];
    sticks.beginStick(si, at(200, 400));
    expect(core.sticks[si].classList.contains('tj-stick')).toBe(true);
    sticks.stickMove(si, at(205, 370)); // horizontal dead zone; just below 30.6px jump threshold
    expect(input.axis).toBe(0);
    expect(input.jumpPressed).toBe(false);
    sticks.stickMove(si, at(251, 369));
    expect(input.axis).toBe(1);
    expect(input.jumpPressed).toBe(true);
    input.jumpPressed = false;
    sticks.stickMove(si, at(251, 300));
    expect(knob.style.left).toBe('calc(50% + 51px)');
    expect(knob.style.top).toBe('calc(50% + -51px)');
    expect(input.jumpPressed).toBe(false);
    expect(input.jump).toBe(true);
    sticks.stickMove(si, at(149, 384)); // 16px is above the 15.3px re-arm boundary
    expect(input.axis).toBe(-1);
    expect(input.jump).toBe(false);
    sticks.stickMove(si, at(200, 369));
    expect(input.jumpPressed).toBe(false);
    sticks.stickMove(si, at(200, 385)); // below re-arm boundary
    sticks.stickMove(si, at(200, 369));
    expect(input.jumpPressed).toBe(true);
    sticks.stickRelease(si);
    expect(input.axis).toBe(0);
    expect(input.jump).toBe(false);
    expect(knob.style.left).toBe('50%');
    expect(knob.style.top).toBe('50%');
  });

  it('button mode ignores vertical drag and keeps horizontal saturation/following', () => {
    const { core, sticks, at } = setup('button');
    sticks.beginStick(0, at(200, 400));
    expect(core.sticks[0].classList.contains('tj-stick')).toBe(false);
    sticks.stickMove(0, at(217.85, 300));
    expect(core.sources.touch[0].axis).toBeCloseTo(0.36363636);
    expect(core.sources.touch[0].jump).toBe(false);
    sticks.stickMove(0, at(300, 300));
    expect(core.sources.touch[0].axis).toBe(1);
    expect(core.sticks[0].style.left).toBe('249px');
    expect(core.knobs[0].style.left).toBe('calc(50% + 51px)');
    expect(core.knobs[0].style.top).toBeUndefined();
  });
});

describe('fixed touch layout (#344)', () => {
  it('fixed beginStick leaves style.left/top untouched and knob offset equals finger delta; over-drag moves origin, not the box', () => {
    const { core, sticks, at } = setup('button', undefined, true);
    core.sticks[0].style.left = '300px'; core.sticks[0].style.top = '200px';   // stale floating coords
    sticks.beginStick(0, at(200, 400));
    expect(core.sticks[0].style.left).toBeFalsy();   // stale inline coords cleared
    expect(core.sticks[0].style.top).toBeFalsy();
    expect(core.sticks[0].classList.contains('fixed')).toBe(true);
    sticks.stickMove(0, at(230, 400));
    expect(core.knobs[0].style.left).toBe('calc(50% + 30px)');
    sticks.stickMove(0, at(300, 400));
    expect(core.knobs[0].style.left).toBe('calc(50% + 51px)');
    expect(core.sides[0].ox).toBe(249);
    expect(core.sticks[0].style.left).toBeFalsy();
  });

  it('floating mode still sets coords and has no fixed class', () => {
    const { core, sticks, at } = setup('button');
    core.sticks[0].classList.add('fixed');
    sticks.beginStick(0, at(200, 400));
    expect(core.sticks[0].style).toMatchObject({ left: '200px', top: '400px' });
    expect(core.sticks[0].classList.contains('fixed')).toBe(false);
  });
});

describe('fixed layout ignores local two-player split screen (#344)', () => {
  it('two humans keep floating sticks even when fixed is on', () => {
    const { core, sticks, at } = setup('button', undefined, true, true);
    sticks.beginStick(1, at(600, 300));
    expect(core.sticks[1].style).toMatchObject({ left: '600px', top: '300px' });
    expect(core.sticks[1].classList.contains('fixed')).toBe(false);
  });
});

describe('release honours auto-hide (#344)', () => {
  it('release keeps .active when autoHide off, removes it when on; knob re-centres either way', () => {
    for (const autoHide of [false, true]) {
      const { core, sticks, at } = setup('button', undefined, true, false, autoHide);
      sticks.beginStick(0, at(200, 400));
      sticks.stickMove(0, at(230, 400));
      sticks.stickRelease(0);
      expect(core.sticks[0].classList.contains('active')).toBe(!autoHide);
      expect(core.knobs[0].style.left).toBe('50%');
      expect(core.knobs[0].style.top).toBe('50%');
    }
  });

  it('floating, autoHide off: box stays at last touch point after release', () => {
    const { core, sticks, at } = setup('button');
    sticks.beginStick(0, at(200, 400));
    sticks.stickRelease(0);
    expect(core.sticks[0].style).toMatchObject({ left: '200px', top: '400px' });
    expect(core.sticks[0].classList.contains('active')).toBe(true);
    expect(core.knobs[0].style.left).toBe('50%');
  });

  it('two humans always hide the box on release', () => {
    const { core, sticks, at } = setup('button', undefined, false, true, false);
    sticks.beginStick(1, at(600, 300));
    sticks.stickRelease(1);
    expect(core.sticks[1].classList.contains('active')).toBe(false);
  });
});
