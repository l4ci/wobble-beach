import { cloneBindings, DEFAULT_BINDINGS } from '../../../src/config/bindings';
import type { AppState } from '../../../src/game/state';
import { createGamepad } from '../../../src/input/gamepad';
import { sampleSources } from '../../../src/input/sample';
import { newReactionIntent, newSourceInputs, type InputHost } from '../../../src/input/types';
import type { Side } from '../../../src/sim/types';

const JUMP = 0, START = 9;
const newPad = (index: number) => ({ index, id: `Pad ${index}`, mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) });

/**
 * People who play a local match with the production gamepad adapter, polled inside `controls()` as the frame does it. They follow
 * the ball, so points happen. `pause` is the host's pause: it runs in the middle of a tick when a pad asks for it.
 */
export function padPlayer(app: AppState, pause: () => void) {
  const s = app.session, all = [newPad(0), newPad(1)], two = s.mode === '2p';
  let menu = false, plugged = two ? [...all] : [all[0]!];
  const pauses: string[] = [];
  const host = {
    env: { devs: two ? ['gamepad', 'gamepad'] : ['auto', 'auto'], isBot: (i: number) => !two && i === 1, twoHumans: () => two },
    menuOpen: () => menu, phase: () => s.match.phase, mode: () => s.mode, bindings: () => bindings,
    pauseGame: () => { pauses.push(s.match.phase); pause(); menu = true; },
  } as unknown as InputHost;
  const bindings = cloneBindings(DEFAULT_BINDINGS), sources = newSourceInputs();
  const pad = createGamepad({ host, sources, reactions: [newReactionIntent(), newReactionIntent()] }, () => plugged as unknown as Gamepad[]);
  return {
    pauses,
    controls() {
      for (const side of [0, 1] as const) {
        const away = s.match.ball.x - 35 - s.match.blobs[side].x;
        all[side]!.axes[0] = Math.abs(away) < 6 ? 0 : Math.sign(away);
        all[side]!.buttons[JUMP]!.pressed = s.match.ball.y > 300;
      }
      pad.poll();
      return sampleSources(sources);
    },
    start(down: boolean) { all[0]!.buttons[START]!.pressed = down; },
    unplug(side: Side) { plugged = plugged.filter(p => p.index !== side); },
    plug() { plugged = two ? [...all] : [all[0]!]; },
    /** The pause screen closes; the frame polls the pads while it is open. */
    closeMenu() { pad.poll(); menu = false; },
  };
}
