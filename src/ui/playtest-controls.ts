import { buttonLabel, keyLabel } from '../config/binding-labels';
import { DEFAULT_BINDINGS } from '../config/bindings';
import type { Device, TouchJump } from '../config/types';
import { t } from '../i18n';
import type { SessionView } from './context';
import type { PlaytestMove } from './contracts/playtest';

/** The devices of the control list. Mouse players use the keys, tilt players the button. */
export const DEVICES = ['wasd', 'touch', 'gamepad'] as const satisfies readonly Device[];
export type Shown = typeof DEVICES[number];

/** The slice of the session the control texts read. */
export type Controls = Pick<SessionView, 'bindings' | 'touchJump'>;

/** The touch layout the player really has: tilt has no stick, so it keeps the button. */
export const touchLayout = (jump: TouchJump, inputs: readonly Device[]): TouchJump => inputs.includes('tilt') ? 'button' : jump;

/** How one device does one move, in the player's own keys and with the touch jump they chose. */
export function controlText(move: PlaytestMove, device: Shown, s: { bindings: Controls['bindings']; touchJump: TouchJump }): string {
  if (device === 'touch' && s.touchJump === 'stick') return t(({ crouch: 'playtest.stickHold', spike: 'playtest.stickTwice', dive: 'playtest.stickDive' } as const)[move]);
  if (move === 'spike') return t('playtest.twice', { key: t('playtest.jump') });
  if (device === 'touch') {
    return t(move === 'crouch' ? 'playtest.hold' : 'playtest.dirTwice', { key: t('playtest.button') });
  }
  // Crouch is the reaction menu's "down" key, as long as it is one of the two the moves use.
  const keys = [s.bindings.wasd.aimDown, s.bindings.arrows.aimDown].filter(k => k === DEFAULT_BINDINGS.wasd.aimDown || k === DEFAULT_BINDINGS.arrows.aimDown) as string[];
  if (device === 'wasd' && keys.length === 0) return t('playtest.noKey');
  const key = device === 'gamepad' ? buttonLabel(1) : keys.length === 2 ? t('playtest.or', { a: keyLabel(keys[0]!), b: keyLabel(keys[1]!) }) : keyLabel(keys[0]!);
  return t(move === 'crouch' ? 'playtest.hold' : 'playtest.dirTwice', { key });
}
