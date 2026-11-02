import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TouchJump } from '../../../src/config/types';
import { createSticks } from '../../../src/input/stick';
import { mkSide, newPlayerInput, type InputCore, type InputHost } from '../../../src/input/types';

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

function setup(mode: TouchJump) {
  vi.useFakeTimers();
  vi.stubGlobal('document', { createElement: element, body: { appendChild() {} } });
  const core: InputCore = {
    host: { touchJump: () => mode } as InputHost,
    inputs: [newPlayerInput(), newPlayerInput()], sides: [mkSide(), mkSide()],
    sticks: [element(), element()], knobs: [element(), element()],
  };
  const sticks = createSticks(core);
  const at = (x: number, y: number) => ({ pointerId: 1, clientX: x, clientY: y }) as PointerEvent;
  return { core, sticks, at };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('touch stick travel and jump stay unchanged (#227)', () => {
  it.each([0, 1])('keeps independent 51px axes and jump/re-arm thresholds on side %i', si => {
    const { core, sticks, at } = setup('stick');
    const input = core.inputs[si], knob = core.knobs[si];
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
    expect(core.inputs[0].axis).toBeCloseTo(0.36363636);
    expect(core.inputs[0].jump).toBe(false);
    sticks.stickMove(0, at(300, 300));
    expect(core.inputs[0].axis).toBe(1);
    expect(core.sticks[0].style.left).toBe('249px');
    expect(core.knobs[0].style.left).toBe('calc(50% + 51px)');
    expect(core.knobs[0].style.top).toBeUndefined();
  });
});
