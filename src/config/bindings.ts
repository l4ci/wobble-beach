/**
 * Rebindable controls: pure types and the default tables (#838). Values are `KeyboardEvent.code` strings for the
 * two keyboard sets and standard-mapping button indices for the gamepad. The defaults are the keys the game had
 * before #838; the input adapters read the live table (src/input/keyboard.ts, src/input/gamepad.ts).
 */

export type KeyAction = 'left' | 'right' | 'jump' | 'jump2' | 'trigger' | 'aimUp' | 'aimDown' | 'aimLeft' | 'aimRight';
export type BindSet = 'wasd' | 'arrows' | 'pad';
/** Only `jump2` may be null (the optional second jump). */
export type KeyBindings = Record<KeyAction, string | null>;
export type PadBindings = Record<KeyAction, number | null>;
export interface Bindings { wasd: KeyBindings; arrows: KeyBindings; pad: PadBindings }
export type BindValue = string | number | null;

export const KEY_ACTIONS: readonly KeyAction[] = ['left', 'right', 'jump', 'jump2', 'trigger', 'aimUp', 'aimDown', 'aimLeft', 'aimRight'];
export const BIND_SETS: readonly BindSet[] = ['wasd', 'arrows', 'pad'];

function deepFreeze<T extends object>(o: T): T {
  for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v);
  return Object.freeze(o);
}

export const DEFAULT_BINDINGS: Readonly<Bindings> = deepFreeze<Bindings>({
  wasd: { left: 'KeyA', right: 'KeyD', jump: 'KeyW', jump2: 'Space', trigger: 'KeyQ', aimUp: 'KeyW', aimDown: 'KeyS', aimLeft: 'KeyA', aimRight: 'KeyD' },
  arrows: { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', jump2: null, trigger: 'Period', aimUp: 'ArrowUp', aimDown: 'ArrowDown', aimLeft: 'ArrowLeft', aimRight: 'ArrowRight' },
  pad: { left: 14, right: 15, jump: 0, jump2: null, trigger: 3, aimUp: 12, aimDown: 13, aimLeft: 14, aimRight: 15 },
});

export function cloneBindings(b: Readonly<Bindings>): Bindings {
  return { wasd: { ...b.wasd }, arrows: { ...b.arrows }, pad: { ...b.pad } };
}
