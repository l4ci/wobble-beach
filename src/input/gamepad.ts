import { usesSource } from './devices';
import { sourceInputs, type InputHost, type PlayerInput, type SourceInputs } from './types';

export type PadList = () => ArrayLike<Gamepad | null>;
export interface PadAdapter {
  /** Einmal pro Frame/Tick: Verbindungen nachführen und die Eingaben der Pad-Seiten setzen. */
  poll(): void;
  /** Wird Seite `side` gerade von einem Gamepad gesteuert? */
  has(side: number): boolean;
}

const DEAD = 0.15;              // Totzone der linken Achse (wie beim Touch-Stick)
const FULL = 0.7;               // ab hier volle Auslenkung
const BTN_JUMP = [0];           // Standard-Mapping: A / Kreuz
const BTN_LEFT = 14, BTN_RIGHT = 15;   // D-Pad
const PLAYING = ['countdown', 'serve', 'play', 'point', 'setend'];

export function stickAxis(x: number): number {
  const a = Math.abs(x);
  return a < DEAD ? 0 : Math.sign(x) * Math.min(1, (a - DEAD) / (FULL - DEAD));
}

// New assignments use connection order. With two humans, surviving physical owners stay on their side.
export function createGamepad(
  core: { host: InputHost; inputs: [PlayerInput, PlayerInput]; sources?: SourceInputs },
  getPads: PadList,
  onActive: (active: boolean) => void = () => {},
): PadAdapter {
  const { host } = core;
  const inputs = sourceInputs(core, 'gamepad');
  let order: number[] = [];                               // Pad-Indizes, älteste Verbindung zuerst
  let owner: [number | null, number | null] = [null, null];   // Pad-Index je Seite
  let active = false;

  function release(i: number): void { inputs[i].axis = 0; inputs[i].jump = false; inputs[i].jumpPressed = false; }

  function poll(): void {
    const list = getPads();
    const live = new Map<number, Gamepad>();
    for (let k = 0; k < list.length; k++) { const p = list[k]; if (p) live.set(p.index, p); }
    const gone = order.filter(ix => !live.has(ix));
    order = order.filter(ix => live.has(ix));
    for (const ix of live.keys()) if (!order.includes(ix)) order.push(ix);

    const humans = [0, 1].filter(i => usesSource({ ...host.env, pad: undefined }, i, 'gamepad'));
    const next: [number | null, number | null] = [null, null];
    if (host.env.twoHumans()) {
      for (const side of humans) if (owner[side] !== null && live.has(owner[side]!)) next[side] = owner[side];
    }
    for (const side of humans) if (next[side] === null) next[side] = order.find(ix => !next.includes(ix)) ?? null;

    let lostPad = false;
    for (let i = 0; i < 2; i++) {
      if (owner[i] !== null && next[i] !== owner[i]) release(i);
      if (owner[i] !== null && gone.includes(owner[i]!)) lostPad = true;
    }
    owner = next;
    if (lostPad && !host.menuOpen() && PLAYING.includes(host.phase())) host.pauseGame();

    if (!host.menuOpen()) {
      for (let i = 0; i < 2; i++) {
        const ix = owner[i]; if (ix === null) continue;
        const p = live.get(ix)!, inp = inputs[i];
        const pressed = (b: number) => !!p.buttons[b]?.pressed;
        const dpad = (pressed(BTN_RIGHT) ? 1 : 0) - (pressed(BTN_LEFT) ? 1 : 0);
        inp.axis = dpad !== 0 ? dpad : stickAxis(p.axes[0] ?? 0);
        const jump = BTN_JUMP.some(pressed);
        if (jump && !inp.jump) inp.jumpPressed = true;
        inp.jump = jump;
      }
    }
    const now = owner[0] !== null || owner[1] !== null;
    if (now !== active) { active = now; onActive(now); }
  }
  return { poll, has: side => owner[side] !== null };
}
