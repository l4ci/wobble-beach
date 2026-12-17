import type { TwoPlayerEnv } from '../device-lock';
import type { PadFallbackFacts, PadLossState } from '../../profile/player-slots';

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

/**
 * Side claim of two local pads (#2571), wrapping the input layer. `needed`: a local two-player match with both humans
 * on pads and two pads connected, but no claim that holds. `sides`: the model name (`Gamepad.id`) of the pad on each side.
 * `claim(side, …)`: the next fresh press on any pad gives that pad `side` and the other pad the other side, then reports
 * the model names per side; B calls `onCancel`. Menu and play input wait meanwhile. The returned function ends it silently,
 * as does the first poll where `live` is false.
 */
export interface PadClaimPort {
  /** Match start (#2572): saved pads that are not connected, and the free pads; null when none is missing. */
  fallback(): PadFallbackFacts | null;
  /** Local match (#2573): per side, what became of the pad it lost (missing, back, unsure); null: no loss. Ends when the match goes on. */
  lost(): readonly [PadLossState | null, PadLossState | null];
  state(): { needed: boolean; sides: readonly [string | null, string | null] };
  claim(side: 0 | 1, onClaimed: (sides: readonly [string | null, string | null]) => void, onCancel: () => void, live: () => boolean): () => void;
}
