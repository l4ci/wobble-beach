import { vi } from 'vitest';
import type { ProfileServiceDeps } from '../../../../src/app/profile-service';

/** The DOM-bound leaves of the profile service as fakes: `toast` records what the player would read. */
export function fakeProfileUi(): ProfileServiceDeps['ui'] {
  return {
    toast: vi.fn(),
    profileButton: vi.fn(),
    resultNotSaved: vi.fn(),
    inputCapabilities: () => ({ hasFine: true, hasCoarse: true, hasTilt: true, hasGamepadApi: true }),
  };
}
