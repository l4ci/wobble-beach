import { gameSounds } from '../../../src/audio/game-sounds';
import { playRewardSound, type RewardSound } from '../../../src/audio/reward-sounds';
import { playUiSound, type UiSound } from '../../../src/audio/ui-sounds';

/**
 * Today's sounds are the game's own functions, not copies. They always play "now" on the browser's speaker, so the game's
 * audio context is handed a stand-in whose clock and output this page sets. That gives exact event times, one volume
 * slider and the same offline render as the new sounds, without a change to the game.
 */
let ctx: BaseAudioContext | null = null, output: AudioNode | null = null, now = 0;

const standIn = new Proxy({}, {
  get(_, key) {
    if (!ctx) return undefined;
    if (key === 'currentTime') return now;
    if (key === 'destination') return output;
    if (key === 'state') return 'running';
    if (key === 'createOscillator') {
      return () => {
        const osc = ctx!.createOscillator(), start = osc.start.bind(osc), at = now;
        osc.start = (when = at) => start(when);   // `beep` starts without a time, which means "now"
        return osc;
      };
    }
    const value: unknown = Reflect.get(ctx, key);
    return typeof value === 'function' ? value.bind(ctx) : value;
  },
});

/** Runs one of the game's sound functions as if the clock stood at `at`. */
export function playToday(context: BaseAudioContext, out: AudioNode, at: number, play: () => void): void {
  ctx = context; output = out; now = at;
  const native = window.AudioContext;
  window.AudioContext = function () { return standIn; } as unknown as typeof AudioContext;
  try { play(); } finally { window.AudioContext = native; }
}

export const today = {
  ...gameSounds,
  ui: (kind: UiSound) => playUiSound(kind),
  reward: (kind: RewardSound) => playRewardSound(kind),
};
