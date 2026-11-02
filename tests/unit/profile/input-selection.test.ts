import { describe, expect, it } from 'vitest';
import { defaultInputs, effectiveInputs, preferredInputs, toggleInput, emptyInputPreferences } from '../../../src/profile/input-selection';
const desktop = { hasFine: true, hasCoarse: false, hasTilt: false };
const mobile = { hasFine: false, hasCoarse: true, hasTilt: true };
describe('local input selection', () => {
  it('defaults to compatible inputs and keeps gamepad eligible before connection', () => {
    expect(defaultInputs(desktop)).toEqual(['mouse', 'wasd', 'arrows', 'gamepad']);
    expect(defaultInputs(mobile)).toEqual(['touch']);
    expect(defaultInputs({ ...mobile, hasFine: true })).toEqual(['mouse', 'wasd', 'arrows', 'gamepad', 'touch']);
  });
  it('orders choices, prevents empty input, and swaps touch/tilt', () => {
    expect(toggleInput(['wasd'], 'wasd')).toEqual(['wasd']);
    expect(toggleInput(['arrows'], 'mouse')).toEqual(['mouse', 'arrows']);
    expect(toggleInput(['gamepad', 'touch'], 'tilt')).toEqual(['gamepad', 'tilt']);
    expect(toggleInput(['tilt'], 'touch')).toEqual(['touch']);
  });
  it('keeps unavailable preferences while providing usable input', () => {
    const prefs = emptyInputPreferences(); prefs.choices['profile:p'] = ['wasd'];
    expect(effectiveInputs(preferredInputs(prefs, 'p', mobile), mobile)).toEqual(['touch']);
    expect(prefs.choices['profile:p']).toEqual(['wasd']);
    expect(effectiveInputs(['tilt'], mobile, true)).toEqual(['touch']);
  });
  it('new profiles start with defaults rather than inheriting guest or another identity', () => {
    const prefs = emptyInputPreferences(); prefs.choices.guest = ['arrows']; prefs.choices['profile:p'] = ['wasd'];
    expect(preferredInputs(prefs, 'new', desktop)).toEqual(['mouse', 'wasd', 'arrows', 'gamepad']);
    expect(preferredInputs(prefs, 'p', desktop)).toEqual(['wasd']);
    expect(preferredInputs(prefs, null, desktop)).toEqual(['arrows']);
  });
});
