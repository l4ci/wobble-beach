import { afterEach, describe, expect, it } from 'vitest';
import { profileDeviceOptions } from '../../../src/ui/components/device-options';
import { setLang } from '../../../src/i18n';

afterEach(() => setLang('de'));
const caps = { hasFine: true, hasCoarse: false, hasTilt: false };
const pad = (opts: ReturnType<typeof profileDeviceOptions>) => opts.find(o => o.value === 'gamepad');
const env = (gamepads: number) => ({ deviceEnv: () => ({ gamepads, coarseOnly: false, shortSide: 800 }) });

describe('gamepad option availability', () => {
  it('is not listed where the Gamepad API is missing', () => {
    expect(pad(profileDeviceOptions({ ...caps, hasGamepadApi: false, ...env(0) }))).toBeUndefined();
  });
  it('is listed but disabled, with a visible hint, until a pad is connected', () => {
    for (const lang of ['de', 'en'] as const) {
      setLang(lang);
      const option = pad(profileDeviceOptions({ ...caps, hasGamepadApi: true, ...env(0) }))!;
      expect(option.disabled).toBe(true);
      expect(option.label).toMatch(/nicht verbunden|not connected/);
      expect(option.title).toBeTruthy();
    }
  });
  it('is enabled the moment one connects and disabled again when it leaves while unselected', () => {
    expect(pad(profileDeviceOptions({ ...caps, hasGamepadApi: true, ...env(1) }))!.disabled).toBeFalsy();
    expect(pad(profileDeviceOptions({ ...caps, hasGamepadApi: true, ...env(0) }))!.disabled).toBe(true);
  });
  it('keeps a selected pad selectable without a connection', () => {
    expect(pad(profileDeviceOptions({ ...caps, hasGamepadApi: true, ...env(0) }, 'gamepad'))!.disabled).toBe(false);
  });
});
