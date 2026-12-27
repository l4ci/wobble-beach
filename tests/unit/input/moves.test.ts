import { afterEach, expect, it, vi } from 'vitest';
import { cloneBindings, DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { attachMoves } from '../../../src/input/moves';
import type { InputCore } from '../../../src/input/types';
import { IDLE } from '../sim/modifier-support';

afterEach(() => { vi.unstubAllGlobals(); });

it('an open reaction menu ends the crouch until the next press (#2982)', () => {
  vi.stubGlobal('addEventListener', () => {});
  const held = [{ held: false }, { held: false }];
  const core = {
    host: { bindings: () => cloneBindings(DEFAULT_BINDINGS), menuOpen: () => false, touchJump: () => 'button', env: { twoHumans: () => false } },
    sources: { gamepad: [{ jump: false, jumpPressed: false }, {}] }, sides: [{ stickId: null }, { stickId: null }], reactions: held,
  } as unknown as InputCore;
  const moves = attachMoves(core, () => true), pad = (b: number[]) => ({ axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: b.includes(i) })) }) as unknown as Gamepad;
  const frame = () => moves.sample([IDLE, IDLE])[0];
  moves.pad(0, pad([1])); expect(frame().crouch).toBe(true);
  held[0]!.held = true;   // the pad loop skips the moves while the menu is open
  expect(frame().crouch).toBeUndefined();
  held[0]!.held = false;
  expect(frame().crouch).toBeUndefined();
  moves.pad(0, pad([1])); expect(frame().crouch, 'the button is still held from before the menu').toBeUndefined();
  moves.pad(0, pad([])); expect(frame().crouch).toBeUndefined();
  moves.pad(0, pad([1])); expect(frame()).toMatchObject({ crouch: true });
  expect(frame().dive, 'one press is no dive').toBeUndefined();
});
