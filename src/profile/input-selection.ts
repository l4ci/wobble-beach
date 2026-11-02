import type { Device } from '../config/types';

export type InputDevice = Exclude<Device, 'auto'>;
export type InputSelection = readonly InputDevice[];
export interface InputCapabilities { hasFine: boolean; hasCoarse: boolean; hasTilt: boolean }
export const INPUT_ORDER: readonly InputDevice[] = ['mouse', 'wasd', 'arrows', 'gamepad', 'touch', 'tilt'];
export interface InputPreferences {
  version: 0 | 1;
  choices: Record<string, InputDevice[]>;
  /** Local recovery journal; never a cloud document or a source for a deleted identity. */
  recovery: Record<string, InputDevice[]>;
  deleted: string[];
}
export const inputKey = (id: string | null): string => id === null ? 'guest' : `profile:${id}`;
export const emptyInputPreferences = (): InputPreferences => ({ version: 0, choices: {}, recovery: {}, deleted: [] });

export function availableInputs(c: InputCapabilities): InputDevice[] {
  return INPUT_ORDER.filter(d => d === 'gamepad' || (d === 'touch' ? c.hasCoarse : d === 'tilt' ? c.hasTilt : c.hasFine));
}
export function defaultInputs(c: InputCapabilities): InputDevice[] {
  if (!c.hasFine && c.hasCoarse) return ['touch'];
  return availableInputs(c).filter(d => d !== 'tilt');
}
export function normalizeInputs(value: unknown): InputDevice[] | null {
  if (!Array.isArray(value)) return null;
  const selected = INPUT_ORDER.filter(d => value.includes(d));
  // Corrupt mutually exclusive pairs recover to the usable, permission-free source.
  const valid = selected.includes('touch') ? selected.filter(d => d !== 'tilt') : selected;
  return valid.length ? valid : null;
}
export function legacyInputs(value: unknown, c: InputCapabilities): InputDevice[] | null {
  return value === 'auto' ? defaultInputs(c) : normalizeInputs([value]);
}
export function toggleInput(selection: InputSelection, device: InputDevice): InputDevice[] {
  if (selection.includes(device)) return selection.length === 1 ? [...selection] : selection.filter(d => d !== device);
  const next = selection.filter(d => !(device === 'touch' && d === 'tilt') && !(device === 'tilt' && d === 'touch'));
  return INPUT_ORDER.filter(d => d === device || next.includes(d));
}
export function preferredInputs(p: InputPreferences, id: string | null, c: InputCapabilities): InputDevice[] {
  return [...(p.choices[inputKey(id)] ?? defaultInputs(c))];
}
/** Unavailable legacy preferences survive unchanged on disk; only the live selection falls back. */
export function effectiveInputs(selection: InputSelection, c: InputCapabilities, denied = false): InputDevice[] {
  const available = availableInputs(c);
  const filtered = selection.map(d => d === 'tilt' && denied ? 'touch' : d).filter(d => available.includes(d));
  return filtered.length ? INPUT_ORDER.filter(d => filtered.includes(d)) : defaultInputs(c);
}
export function decodeInputPreferences(value: unknown): InputPreferences {
  const out = emptyInputPreferences();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  const raw = value as Record<string, unknown>;
  out.version = raw.version === 1 ? 1 : 0;
  out.deleted = Array.isArray(raw.deleted) ? [...new Set(raw.deleted.filter((v): v is string => typeof v === 'string' && v.startsWith('profile:')))] : [];
  for (const field of ['choices', 'recovery'] as const) {
    const map = raw[field];
    if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
    for (const [key, value] of Object.entries(map)) {
      const selection = normalizeInputs(value);
      if (selection && (key === 'guest' || key.startsWith('profile:')) && (field === 'choices' || !out.deleted.includes(key))) out[field][key] = selection;
    }
  }
  return out;
}
