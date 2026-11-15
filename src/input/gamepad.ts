import { usesSource } from './devices';
import { cancelReaction, openReaction, releaseReaction, sourceInputs, type InputHost, type MenuAction, type PlayerInput, type ReactionIntents, type SourceInputs } from './types';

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
const BTN_LEFT = 14, BTN_RIGHT = 15, BTN_UP = 12, BTN_DOWN = 13;   // D-Pad
/** Y / Dreieck: hält das Reaktionsmenü offen (Standard-Mapping, sonst ungenutzt). */
export const BTN_REACT = 3;
const PLAYING = ['countdown', 'serve', 'play', 'point', 'setend'];

export function stickAxis(x: number): number {
  const a = Math.abs(x);
  return a < DEAD ? 0 : Math.sign(x) * Math.min(1, (a - DEAD) / (FULL - DEAD));
}

// New assignments use connection order. With two humans, surviving physical owners stay on their side.
export function createGamepad(
  core: { host: InputHost; inputs: [PlayerInput, PlayerInput]; sources?: SourceInputs; reactions?: ReactionIntents },
  getPads: PadList,
  onActive: (active: boolean) => void = () => {},
): PadAdapter {
  const { host } = core;
  const inputs = sourceInputs(core, 'gamepad');
  let order: number[] = [];                               // Pad-Indizes, älteste Verbindung zuerst
  let owner: [number | null, number | null] = [null, null];   // Pad-Index je Seite
  let active = false;
  const menuHeld = new Map<number, Set<MenuAction>>();
  /** Sides whose menu this pad holds open. */
  const padHeld = [false, false];
  function dropMenu(i: number, cancel: boolean): void {
    if (!padHeld[i]) return;
    padHeld[i] = false;
    if (cancel) cancelReaction(core.reactions![i]); else releaseReaction(core.reactions![i]);
  }

  function release(i: number): void { dropMenu(i, true); inputs[i].axis = 0; inputs[i].jump = false; inputs[i].jumpPressed = false; }

  function poll(): void {
    const list = getPads();
    const live = new Map<number, Gamepad>();
    for (let k = 0; k < list.length; k++) { const p = list[k]; if (p) live.set(p.index, p); }
    for (const ix of menuHeld.keys()) if (!live.has(ix)) menuHeld.delete(ix);
    for (const p of live.values()) {
      if (p.mapping !== 'standard') continue;
      const held = new Set<MenuAction>();
      for (const [button, action] of [[BTN_LEFT, 'left'], [BTN_RIGHT, 'right'], [BTN_UP, 'up'], [BTN_DOWN, 'down']] as const) {
        if (p.buttons[button]?.pressed) held.add(action);
      }
      const previous = menuHeld.get(p.index);
      menuHeld.set(p.index, held);
      if (host.menuOpen()) for (const action of held) if (!previous?.has(action)) host.menuAction?.(action);
    }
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

    if (host.menuOpen()) { dropMenu(0, true); dropMenu(1, true); }
    if (!host.menuOpen()) {
      for (let i = 0; i < 2; i++) {
        const ix = owner[i]; if (ix === null) continue;
        const p = live.get(ix)!, inp = inputs[i];
        const pressed = (b: number) => !!p.buttons[b]?.pressed;
        const react = core.reactions?.[i];
        if (react && (host.reactionsOn?.() ?? true) && pressed(BTN_REACT)) {
          // Menu open: stick or D-pad aim, the wobble gets neutral input.
          if (!padHeld[i]) { padHeld[i] = true; openReaction(react); }
          const dx = (pressed(BTN_RIGHT) ? 1 : 0) - (pressed(BTN_LEFT) ? 1 : 0), dy = (pressed(BTN_DOWN) ? 1 : 0) - (pressed(BTN_UP) ? 1 : 0);
          react.aim.x = dx || dy ? dx : p.axes[0] ?? 0; react.aim.y = dx || dy ? dy : p.axes[1] ?? 0;
          inp.axis = 0; inp.jump = false; inp.jumpPressed = false;
          continue;
        }
        dropMenu(i, false);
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
