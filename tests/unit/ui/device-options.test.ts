import { describe, expect, it } from 'vitest';
import { deviceOptions, profileDeviceOptions } from '../../../src/ui/components/device-options';
import { tourDeviceOptions } from '../../../src/ui/tournament-devices';
import { INPUT_ORDER, type InputCapabilities } from '../../../src/profile/input-selection';
import type { Device } from '../../../src/config/types';

const environment = (caps: InputCapabilities, gamepads = 1) => ({
  ...caps, hasGamepadApi: caps.hasGamepadApi ?? true,
  deviceEnv: () => ({ gamepads, coarseOnly: !caps.hasFine, shortSide: 800 }),
});
const choices = (caps: InputCapabilities, selected: Device, gamepads = 1) => {
  const ctx = environment(caps, gamepads);
  return [
    profileDeviceOptions(ctx, selected),
    deviceOptions({ ...ctx, session: { mode: 'bot', devs: [selected, 'arrows'] } }, 0),
    tourDeviceOptions(ctx, selected),
  ];
};

describe('device options shared by profile, match and tournament', () => {
  it.each(INPUT_ORDER)('retains an unavailable saved %s as a disabled chip on all three screens', selected => {
    const caps = { hasFine: false, hasCoarse: false, hasTilt: false, hasGamepadApi: false };
    expect(choices(caps, selected).filter(options => options.some(o => o.value === selected && o.disabled)).length).toBe(3);
    for (const options of choices(caps, selected)) {
      expect(options.map(o => o.value)).toEqual([selected]);
      expect(options[0].disabled).toBe(true);
      expect(options[0].icon).toBeDefined();
    }
  });

  it.each([
    [{ hasFine: true, hasCoarse: false, hasTilt: false }, ['mouse', 'wasd', 'arrows', 'gamepad']],
    [{ hasFine: false, hasCoarse: true, hasTilt: true }, ['gamepad', 'touch', 'tilt']],
    [{ hasFine: true, hasCoarse: true, hasTilt: true }, [...INPUT_ORDER]],
    [{ hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: false }, ['mouse', 'wasd', 'arrows']],
  ] as const)('preserves available choices and their order for %j', (caps, expected) => {
    for (const options of choices(caps, expected[0])) {
      expect(options.map(o => o.value)).toEqual(expected);
      expect(options.every(o => !o.disabled)).toBe(true);
    }
  });

  it('keeps disconnected selected pads selectable, and unselected pads disabled with their hint', () => {
    const caps = { hasFine: true, hasCoarse: false, hasTilt: false };
    for (const options of choices(caps, 'gamepad', 0)) {
      expect(options.find(o => o.value === 'gamepad')).toMatchObject({ disabled: false, tip: expect.any(String) });
    }
    for (const options of choices(caps, 'wasd', 0)) {
      expect(options.find(o => o.value === 'gamepad')).toMatchObject({ disabled: true, tip: expect.any(String) });
    }
  });

  it('retains local co-op restrictions and the unavailable current choice', () => {
    const ctx = environment({ hasFine: true, hasCoarse: true, hasTilt: true }, 1);
    const options = deviceOptions({ ...ctx, session: { mode: '2p', devs: ['tilt', 'wasd'] } }, 0);
    expect(options.find(o => o.value === 'tilt')?.disabled).toBe(true);
    expect(options.find(o => o.value === 'wasd')?.disabled).toBe(true);
    expect(options.find(o => o.value === 'arrows')?.disabled).toBe(false);
  });
});
