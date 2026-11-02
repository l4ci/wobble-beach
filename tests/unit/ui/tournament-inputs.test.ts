import { describe, expect, it } from 'vitest';
import { devListTour, tourDeviceChoices } from '../../../src/ui/tournament-devices';

describe('concrete tournament input choices', () => {
  it('offers gamepad before hotplug and every supported concrete input in canonical order', () => {
    const ctx = { hasFine: true, hasCoarse: true, hasTilt: true };
    expect(devListTour(ctx)).toEqual(['mouse', 'wasd', 'arrows', 'gamepad', 'touch', 'tilt']);
    expect(tourDeviceChoices(ctx)).toEqual(['mouse', 'wasd', 'arrows', 'gamepad', 'touch', 'tilt']);
  });
  it('offers mobile controls plus gamepad without a keyboard or auto option', () => {
    const ctx = { hasFine: false, hasCoarse: true, hasTilt: true };
    expect(devListTour(ctx)).toEqual(['gamepad', 'touch', 'tilt']);
    expect(tourDeviceChoices(ctx)).toEqual(['gamepad', 'touch', 'tilt']);
  });
  it('keeps unavailable selections visible in both setup and pairing pickers', () => {
    const ctx = { hasFine: false, hasCoarse: true, hasTilt: false };
    expect(devListTour(ctx, 'arrows')).toEqual(['arrows', 'gamepad', 'touch']);
    expect(tourDeviceChoices(ctx, 'tilt')).toEqual(['gamepad', 'touch', 'tilt']);
    expect(tourDeviceChoices(ctx, 'touch')).toEqual(['gamepad', 'touch']);
  });
});
