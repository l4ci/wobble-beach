import type { TwoPlayerEnv } from '../device-lock';

/** Device facts a picker or option list reads (capabilities plus the live environment). */
export interface DevicePorts {
  hasFine: boolean;
  hasCoarse: boolean;
  /** Touch device with an orientation sensor API: "tilt" is selectable as a device (#132) */
  hasTilt: boolean;
  hasGamepadApi: boolean;
  /** Device facts read live (no cache): every evaluation sees the current keyboard, rotation and gamepad. */
  deviceEnv(): TwoPlayerEnv;
}

/**
 * Gamepad capture for rebinding (#838), wrapping the input layer: `capture` reports the next fresh button press once
 * (B and losing the pad call `onCancel`) and blocks menu and play input meanwhile; the returned function ends it silently.
 */
export interface BindingPadPort {
  capture(onButton: (index: number) => void, onCancel: () => void): () => void;
  /** connected: any live pad; standard: any live pad with the standard mapping. */
  state(): { connected: boolean; standard: boolean };
}
