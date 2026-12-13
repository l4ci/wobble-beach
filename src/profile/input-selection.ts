import type { Device } from '../config/types';

export type InputDevice = Exclude<Device, 'auto'>;
export type InputSelection = readonly InputDevice[];
export interface InputCapabilities {
  hasFine: boolean; hasCoarse: boolean; hasTilt: boolean;
  /** Browser exposes the Gamepad API (supported, not necessarily connected). Absent means supported. */
  hasGamepadApi?: boolean;
}
export const INPUT_ORDER: readonly InputDevice[] = ['mouse', 'wasd', 'arrows', 'gamepad', 'touch', 'tilt'];
export interface InputPreferences {
  version: 0 | 1 | 2;
  choices: Record<string, InputDevice[]>;
  /** Local recovery journal; never a cloud document or a source for a deleted identity. */
  recovery: Record<string, InputDevice[]>;
  deleted: string[];
}
export const inputKey = (id: string | null): string => id === null ? 'guest' : `profile:${id}`;
export const emptyInputPreferences = (): InputPreferences => ({ version: 0, choices: {}, recovery: {}, deleted: [] });
/** Forgets the input choice of deleted profile `id` and marks it deleted, so no migration or recovery brings it back. */
export function forgetDeletedProfile(p: InputPreferences, id: string): void {
  const key = inputKey(id);
  delete p.choices[key]; delete p.recovery[key];
  if (!p.deleted.includes(key)) p.deleted.push(key);
}

export function availableInputs(c: InputCapabilities): InputDevice[] {
  return INPUT_ORDER.filter(d => d === 'gamepad' ? c.hasGamepadApi !== false : d === 'touch' ? c.hasCoarse : d === 'tilt' ? c.hasTilt : c.hasFine);
}
/** One device: touch without a fine pointer, WASD with keyboard and mouse. A connected gamepad never changes it. */
export function defaultInputs(c: InputCapabilities): InputDevice[] {
  return [!c.hasFine && c.hasCoarse ? 'touch' : 'wasd'];
}
/** Decodes a stored list (legacy lists may hold several devices); the caller reduces it to one. */
export function normalizeInputs(value: unknown): InputDevice[] | null {
  if (!Array.isArray(value)) return null;
  const selected = INPUT_ORDER.filter(d => value.includes(d));
  // Corrupt mutually exclusive pairs recover to the usable, permission-free source.
  const valid = selected.includes('touch') ? selected.filter(d => d !== 'tilt') : selected;
  return valid.length ? valid : null;
}
/** First entry of a list in INPUT_ORDER; ignores capabilities. */
const firstInput = (list: readonly InputDevice[]): InputDevice[] => {
  const normalized = normalizeInputs(list);
  return normalized ? normalized.slice(0, 1) : [];
};
/** Pre-v2 'auto' meant every available device (touch alone on phones); migration reduces it to one. */
export function legacyInputs(value: unknown, c: InputCapabilities): InputDevice[] | null {
  if (value !== 'auto') return normalizeInputs([value]);
  return !c.hasFine && c.hasCoarse ? ['touch'] : availableInputs(c).filter(d => d !== 'tilt');
}
/** Selecting a device replaces the previous one; selecting the active one changes nothing. */
export function toggleInput(selection: InputSelection, device: InputDevice): InputDevice[] {
  return selection.length === 1 && selection[0] === device ? [...selection] : [device];
}
export function preferredInputs(p: InputPreferences, id: string | null, c: InputCapabilities): InputDevice[] {
  const saved = p.choices[inputKey(id)];
  return saved ? firstInput(saved) : defaultInputs(c);
}
/** Unavailable preferences survive unchanged on disk; only the live selection falls back. */
export function effectiveInputs(selection: InputSelection, c: InputCapabilities, denied = false): InputDevice[] {
  const available = availableInputs(c);
  const chosen = firstInput(selection.map(d => d === 'tilt' && denied ? 'touch' : d));
  const [pick] = chosen;
  return pick !== undefined && available.includes(pick) ? chosen : defaultInputs(c);
}
/** First saved device the capabilities support, in INPUT_ORDER; the default when none is supported. */
export function reduceInputs(list: readonly InputDevice[], c: InputCapabilities): InputDevice[] {
  const available = availableInputs(c);
  const normalized = normalizeInputs(list) ?? [];
  const first = normalized.find(d => available.includes(d));
  return first ? [first] : defaultInputs(c);
}
/** v0/v1 -> v2: every saved multi-device list becomes one device; the original list stays in `recovery`. Idempotent. */
export function reduceInputPreferences(p: InputPreferences, c: InputCapabilities): InputPreferences {
  const out: InputPreferences = {
    version: 2, choices: {}, recovery: { ...Object.fromEntries(Object.entries(p.recovery).map(([k, v]) => [k, [...v]])) }, deleted: [...p.deleted],
  };
  for (const [key, list] of Object.entries(p.choices)) {
    // A saved single device is kept even where unsupported: effectiveInputs explains it and nothing is lost.
    out.choices[key] = list.length === 1 ? [...list] : reduceInputs(list, c);
    // A single unsupported device stays as the preference (the effective fallback explains it); only a changed list is journaled.
    if (list.length > 1 && !out.recovery[key]) out.recovery[key] = [...list];
  }
  for (const [key, list] of Object.entries(p.recovery)) {
    if (!p.choices[key] && !p.deleted.includes(key)) out.recovery[key] = [...list];
  }
  return out;
}
export function decodeInputPreferences(value: unknown): InputPreferences {
  const out = emptyInputPreferences();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  const raw = value as Record<string, unknown>;
  out.version = raw.version === 2 ? 2 : raw.version === 1 ? 1 : 0;
  out.deleted = Array.isArray(raw.deleted) ? [...new Set(raw.deleted.filter((v): v is string => typeof v === 'string' && v.startsWith('profile:')))] : [];
  for (const field of ['choices', 'recovery'] as const) {
    const map = raw[field];
    if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
    for (const [key, value] of Object.entries(map)) {
      const selection = normalizeInputs(value);
      if (selection && (key === 'guest' || key.startsWith('profile:')) && (field === 'choices' || !out.deleted.includes(key))) out[field][key] = out.version === 2 && field === 'choices' ? selection.slice(0, 1) : selection;
    }
  }
  return out;
}
