import { describe, expect, it } from 'vitest';
import {
  availableInputs, decodeInputPreferences, defaultInputs, effectiveInputs, emptyInputPreferences, forgetDeletedProfile, preferredInputs,
  reduceInputPreferences, toggleInput, type InputPreferences,
} from '../../../src/profile/input-selection';
const desktop = { hasFine: true, hasCoarse: false, hasTilt: false };
const mobile = { hasFine: false, hasCoarse: true, hasTilt: true };
const hybrid = { hasFine: true, hasCoarse: true, hasTilt: false };
describe('single input selection', () => {
  it('defaults to exactly one device per capability set', () => {
    expect(defaultInputs(desktop)).toEqual(['wasd']);
    expect(defaultInputs(hybrid)).toEqual(['wasd']);
    expect(defaultInputs(mobile)).toEqual(['touch']);
    expect(defaultInputs({ ...desktop, hasGamepadApi: true })).toEqual(['wasd']);
  });
  it('replaces the previous device on select and never leaves it empty', () => {
    expect(toggleInput(['wasd'], 'wasd')).toEqual(['wasd']);
    expect(toggleInput(['wasd'], 'mouse')).toEqual(['mouse']);
    expect(toggleInput(['gamepad'], 'tilt')).toEqual(['tilt']);
    expect(toggleInput(['tilt'], 'touch')).toEqual(['touch']);
  });
  it('lists gamepad only where the Gamepad API exists', () => {
    expect(availableInputs({ ...desktop, hasGamepadApi: true })).toContain('gamepad');
    expect(availableInputs({ ...desktop, hasGamepadApi: false })).not.toContain('gamepad');
  });
  it('keeps unavailable preferences while providing one usable input', () => {
    const prefs = emptyInputPreferences(); prefs.choices['profile:p'] = ['wasd'];
    expect(effectiveInputs(preferredInputs(prefs, 'p', mobile), mobile)).toEqual(['touch']);
    expect(prefs.choices['profile:p']).toEqual(['wasd']);
    expect(effectiveInputs(['tilt'], mobile, true)).toEqual(['touch']);
    expect(effectiveInputs(['gamepad'], { ...desktop, hasGamepadApi: false })).toEqual(['wasd']);
    expect(effectiveInputs(['gamepad'], { ...desktop, hasGamepadApi: true })).toEqual(['gamepad']);
  });
  it('new profiles start with defaults rather than inheriting guest or another identity', () => {
    const prefs = emptyInputPreferences(); prefs.choices.guest = ['arrows']; prefs.choices['profile:p'] = ['wasd'];
    expect(preferredInputs(prefs, 'new', desktop)).toEqual(['wasd']);
    expect(preferredInputs(prefs, 'p', desktop)).toEqual(['wasd']);
    expect(preferredInputs(prefs, null, desktop)).toEqual(['arrows']);
  });
  it('never returns several devices, even for a stored list', () => {
    const prefs = emptyInputPreferences(); prefs.choices.guest = ['wasd', 'mouse'];
    expect(preferredInputs(prefs, null, desktop)).toHaveLength(1);
    expect(effectiveInputs(['wasd', 'arrows'], desktop)).toHaveLength(1);
  });
});
describe('legacy multi-device migration', () => {
  const v1 = (choices: Record<string, string[]>) => decodeInputPreferences({ version: 1, choices, recovery: {}, deleted: [] });
  it('keeps the first supported device in INPUT_ORDER regardless of array order', () => {
    const out = reduceInputPreferences(v1({ guest: ['gamepad', 'arrows', 'mouse'] }), { ...desktop, hasGamepadApi: true });
    expect(out.version).toBe(2);
    expect(out.choices.guest).toEqual(['mouse']);
    expect(out.recovery.guest).toEqual(['mouse', 'arrows', 'gamepad']);
  });
  it('honours capabilities and gamepad API support', () => {
    expect(reduceInputPreferences(v1({ guest: ['wasd', 'touch'] }), { ...mobile, hasGamepadApi: true }).choices.guest).toEqual(['touch']);
    expect(reduceInputPreferences(v1({ guest: ['gamepad', 'touch'] }), { ...mobile, hasGamepadApi: true }).choices.guest).toEqual(['gamepad']);
    expect(reduceInputPreferences(v1({ guest: ['gamepad', 'touch'] }), { ...mobile, hasGamepadApi: false }).choices.guest).toEqual(['touch']);
  });
  it('leaves singletons alone, uses the default when nothing is supported and is idempotent', () => {
    const c = { ...desktop, hasGamepadApi: true };
    const once = reduceInputPreferences(v1({ guest: ['arrows'], 'profile:a': ['touch', 'arrows', 'tilt'], 'profile:b': ['touch'] }), c);
    expect(once.choices.guest).toEqual(['arrows']);
    expect(once.recovery.guest).toBeUndefined();
    expect(once.choices['profile:a']).toEqual(['arrows']);
    expect(once.choices['profile:b']).toEqual(['touch']); // an unsupported single device is kept, the effective fallback explains it
    expect(reduceInputPreferences(v1({ guest: ['mouse', 'wasd'] }), { ...mobile, hasGamepadApi: false }).choices.guest).toEqual(['touch']);
    expect(once.recovery['profile:a']).toEqual(['arrows', 'touch']);
    expect(reduceInputPreferences(once, c)).toEqual(once);
  });
  it('decodes a version-2 choice list as one device', () => {
    expect(decodeInputPreferences({ version: 2, choices: { guest: ['wasd', 'mouse'] }, recovery: {}, deleted: [] }).choices.guest).toEqual(['mouse']);
  });
  it('forgets a deleted profile\'s choice and recovery and marks it deleted once', () => {
    const p: InputPreferences = { version: 2, choices: { 'profile:a': ['wasd'], guest: ['mouse'] }, recovery: { 'profile:a': ['arrows'] }, deleted: [] };
    forgetDeletedProfile(p, 'a'); forgetDeletedProfile(p, 'a');
    expect(p).toEqual({ version: 2, choices: { guest: ['mouse'] }, recovery: {}, deleted: ['profile:a'] });
  });
});
