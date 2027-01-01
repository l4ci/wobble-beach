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

it('the down arrow of the cross crouches, twice dives, and free court is no spike (#3247)', () => {
  const listeners = new Map<string, ((e: unknown) => void)[]>();
  vi.stubGlobal('addEventListener', (name: string, cb: (e: unknown) => void) => listeners.set(name, [...listeners.get(name) ?? [], cb]));
  const emit = (name: string, id: number) => listeners.get(name)?.forEach(cb => cb({ pointerType: 'touch', pointerId: id, clientX: 10, clientY: 10, target: null, timeStamp: 0 }));
  const side = { stickId: null as number | null, cross: true, down: false, downs: 0 };
  const touch = [{ jump: true, jumpPressed: false }, {}];
  const core = {
    host: { bindings: () => cloneBindings(DEFAULT_BINDINGS), menuOpen: () => false, touchJump: () => 'stick', env: { twoHumans: () => false } },
    sources: { touch }, sides: [side, { stickId: null }], places: { hit: () => null },
  } as unknown as InputCore;
  const moves = attachMoves(core, () => true), frame = () => moves.sample([IDLE, IDLE])[0];
  const down = () => { Object.assign(side, { stickId: 1, down: true, downs: side.downs + 1 }); emit('pointerdown', 1); };
  const up = () => { Object.assign(side, { stickId: null, down: false }); emit('pointerup', 1); };
  down(); expect(frame()).toMatchObject({ crouch: true });
  expect(frame().dive).toBeUndefined();
  up(); expect(frame().crouch).toBeUndefined();
  down(); expect(frame()).toMatchObject({ crouch: true, dive: true });
  emit('pointerdown', 2); expect(touch[0]!.jumpPressed).toBe(false);
});
