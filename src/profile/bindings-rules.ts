import { BIND_SETS, KEY_ACTIONS, cloneBindings, type BindSet, type BindValue, type Bindings, type KeyAction } from '../config/bindings';

/**
 * Rules for rebinding controls (#838): reserved inputs, conflicts and atomic swaps. Pure; the editor and the
 * settings codec share them.
 *
 * Contexts: play (left, right, jump, jump2), aim (the four aim actions, live only while the reaction menu is held)
 * and the trigger, which is live in both. Inside one set a value may sit in play and in aim at once (W is jump and
 * aim up); it may not repeat inside one context or collide with the trigger. The two keyboard sets share no value
 * at all. The pad table is separate from both.
 */

export interface BindingRef { set: BindSet; action: KeyAction }

const PLAY: ReadonlySet<KeyAction> = new Set<KeyAction>(['left', 'right', 'jump', 'jump2']);
const AIM: ReadonlySet<KeyAction> = new Set<KeyAction>(['aimUp', 'aimDown', 'aimLeft', 'aimRight']);

/**
 * Keys no binding may take: menu and browser navigation (Escape, Tab, Enter, NumpadEnter, ContextMenu), modifiers
 * (Shift, Control, Alt, Meta, both sides, plus the OS keys), CapsLock, and F1 to F12 (browser and system shortcuts).
 */
const RESERVED_KEYS: ReadonlySet<string> = new Set([
  'Escape', 'Tab', 'Enter', 'NumpadEnter', 'ContextMenu', 'CapsLock', 'OSLeft', 'OSRight',
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight',
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
]);
/** Standard-mapping buttons the menu and the system own: 1 (B: back, capture cancel), 8 (Back), 9 (Start), 16 (Home). */
const RESERVED_BUTTONS: ReadonlySet<number> = new Set([1, 8, 9, 16]);

export function isReservedKey(code: string): boolean { return RESERVED_KEYS.has(code); }
export function isReservedButton(index: number): boolean { return RESERVED_BUTTONS.has(index); }

/** True when two actions of one set are live at the same time, so they may not share a value. */
function overlaps(a: KeyAction, b: KeyAction): boolean {
  return a === 'trigger' || b === 'trigger' || (PLAY.has(a) && PLAY.has(b)) || (AIM.has(a) && AIM.has(b));
}

/** Every other binding that `value` would collide with if it were assigned to (set, action). */
export function conflictsOf(b: Readonly<Bindings>, set: BindSet, action: KeyAction, value: BindValue): BindingRef[] {
  if (value === null) return [];
  const out: BindingRef[] = [];
  for (const s of BIND_SETS) {
    if (s === 'pad' ? set !== 'pad' : set === 'pad') continue;
    for (const a of KEY_ACTIONS) {
      if (s === set && a === action) continue;
      if (b[s][a] !== value) continue;
      if (s === set ? overlaps(a, action) : true) out.push({ set: s, action: a });
    }
  }
  return out;
}

/** Highest button index of the standard gamepad mapping; `KeyboardEvent.code` values are far shorter than the key cap. */
const MAX_BUTTON = 16;
const MAX_KEY_CODE = 32;

/** A non-null value of the right type for its set: a non-reserved key code of 1..32 chars, or a non-reserved button 0..16. */
export function validValue(set: BindSet, v: unknown): v is string | number {
  if (set === 'pad') return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_BUTTON && !isReservedButton(v);
  return typeof v === 'string' && v.length >= 1 && v.length <= MAX_KEY_CODE && !isReservedKey(v);
}

export function validateBindings(b: Readonly<Bindings>): boolean {
  for (const set of BIND_SETS) for (const action of KEY_ACTIONS) {
    const v = b[set][action];
    if (v === null) { if (action !== 'jump2') return false; continue; }
    if (!validValue(set, v) || conflictsOf(b, set, action, v).length > 0) return false;
  }
  return true;
}

/**
 * Assign `value` to (set, action) and hand the old value to every conflicting owner. The whole result is
 * validated; null means no valid result (reserved value, a required action cleared, or a swap that creates a
 * new collision). The input is never changed.
 */
export function swapBinding(b: Readonly<Bindings>, set: BindSet, action: KeyAction, value: BindValue): Bindings | null {
  if (value !== null && !validValue(set, value)) return null;
  const old = b[set][action];
  const next = cloneBindings(b);
  const write = (s: BindSet, a: KeyAction, v: BindValue) => { (next[s] as Record<KeyAction, BindValue>)[a] = v; };
  for (const c of conflictsOf(b, set, action, value)) write(c.set, c.action, old);
  write(set, action, value);
  return validateBindings(next) ? next : null;
}
