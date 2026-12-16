import { buttonAim } from './button-aim';
import { usesSource } from './devices';
import { cancelReaction, openReaction, releaseReaction, sourceInputs, type InputHost, type MenuAction, type ReactionIntents, type SourceInputs } from './types';
import { isMatchRunning } from '../sim/phase-class';
import { DEFAULT_BINDINGS } from '../config/bindings';

export type PadList = () => ArrayLike<Gamepad | null>;
export interface PadAdapter {
  /** Once per frame/tick: update connections and set the inputs of the pad sides. */
  poll(): void;
  /** Is side `side` currently steered by a gamepad? */
  has(side: number): boolean;
  /**
   * Rebinding (#838): waits until every button of every live standard pad is up, then reports the first fresh press
   * once: B (1) cancels, any other index goes to `onButton`. Losing the last standard pad cancels. While active, no
   * menu action, pause or play input. The returned function ends capture silently.
   */
  capture(onButton: (index: number) => void, onCancel: () => void): () => void;
  /** connected: any live pad; standard: any live pad with the standard mapping. */
  state(): { connected: boolean; standard: boolean };
}

const DEAD = 0.15;              // dead zone of the left axis (as on the touch stick)
const FULL = 0.7;               // full deflection from here on
const BTN_BACK = 1;
const BTN_LEFT = 14, BTN_RIGHT = 15, BTN_UP = 12, BTN_DOWN = 13;   // D-Pad
/** Menu navigation stays fixed; play reads the rebindable table (standard pads) or the defaults (other pads). */
const MENU_BUTTONS = [[9, 'pause'], [BTN_BACK, 'back'], [0, 'confirm'], [BTN_LEFT, 'left'], [BTN_RIGHT, 'right'], [BTN_UP, 'up'], [BTN_DOWN, 'down']] as const;
const REPEAT_DELAY = 350, REPEAT_INTERVAL = 100;
type MenuHeld = { held: Set<MenuAction>; repeat: Map<MenuAction, number> };
interface Capture { onButton(index: number): void; onCancel(): void; armed: boolean; ready: Set<number> }
const anyDown = (p: Gamepad): boolean => Array.prototype.some.call(p.buttons, (b: GamepadButton | null) => !!b?.pressed);

export function stickAxis(x: number): number {
  const a = Math.abs(x);
  return a < DEAD ? 0 : Math.sign(x) * Math.min(1, (a - DEAD) / (FULL - DEAD));
}

// New assignments use connection order. With two humans, surviving physical owners stay on their side.
export function createGamepad(
  core: { host: InputHost; sources: SourceInputs; reactions?: ReactionIntents },
  getPads: PadList,
  onActive: (active: boolean) => void = () => {},
): PadAdapter {
  const { host } = core;
  const inputs = sourceInputs(core, 'gamepad');
  let order: number[] = [];                               // pad indices, oldest connection first
  let owner: [number | null, number | null] = [null, null];   // pad index per side
  let active = false;
  const menuHeld = new Map<number, MenuHeld>();
  /** Buttons held per pad at the last poll, for `host.padPress`. */
  const buttonsHeld = new Map<number, boolean[]>();
  /** Sides whose menu this pad holds open. */
  const padHeld = [false, false];
  let capture: Capture | null = null;
  function livePads(): Map<number, Gamepad> {
    const list = getPads(), live = new Map<number, Gamepad>();
    for (let k = 0; k < list.length; k++) { const p = list[k]; if (p) live.set(p.index, p); }
    return live;
  }
  /** One capture step. The press that opened capture is ignored: nothing counts until all buttons were up once. */
  function pollCapture(c: Capture, live: Map<number, Gamepad>): void {
    const pads = [...live.values()].filter(p => p.mapping === 'standard');
    for (const ix of c.ready) if (!pads.some(p => p.index === ix)) c.ready.delete(ix);
    if (pads.length === 0) { capture = null; c.onCancel(); return; }
    if (!c.armed) {
      if (pads.some(anyDown)) return;
      c.armed = true;
    }
    for (const p of pads) {
      // A pad seen with a button down (it connected during capture) counts only after all its buttons were up.
      if (!c.ready.has(p.index)) { if (!anyDown(p)) c.ready.add(p.index); continue; }
      const ix = Array.prototype.findIndex.call(p.buttons, (b: GamepadButton | null) => !!b?.pressed);
      if (ix < 0) continue;
      capture = null;   // readMenu already saw this press as held: it is no menu edge on the next poll
      if (ix === BTN_BACK) c.onCancel(); else c.onButton(ix);
      return;
    }
  }
  /** True when any button of any live pad went down since the last poll. A pad first seen with a button down counts: browsers reveal a pad on a press. */
  function freshPress(live: Map<number, Gamepad>): boolean {
    let fresh = false;
    for (const ix of buttonsHeld.keys()) if (!live.has(ix)) buttonsHeld.delete(ix);
    for (const p of live.values()) {
      const now = Array.prototype.map.call(p.buttons, (b: GamepadButton | null) => !!b?.pressed) as boolean[], before = buttonsHeld.get(p.index);
      if (now.some((down, i) => down && !before?.[i])) fresh = true;
      buttonsHeld.set(p.index, now);
    }
    return fresh;
  }
  function dropMenu(i: number, cancel: boolean): void {
    if (!padHeld[i]) return;
    padHeld[i] = false;
    if (cancel) cancelReaction(core.reactions![i]); else releaseReaction(core.reactions![i]);
  }

  function release(i: number): void { dropMenu(i, true); inputs[i].axis = 0; inputs[i].jump = false; inputs[i].jumpPressed = false; }

  function readMenu(live: Map<number, Gamepad>, menuOpen: boolean): MenuAction | undefined {
    const now = performance.now();
    let action: MenuAction | undefined;
    for (const ix of menuHeld.keys()) if (!live.has(ix)) menuHeld.delete(ix);
    // Observe every physical pad, including pads not selected for play. Save all holds
    // before dispatch: opening pause must not turn a held jump into a menu confirm.
    for (const p of live.values()) {
      if (p.mapping !== 'standard') { menuHeld.delete(p.index); continue; }
      const held = new Set<MenuAction>();
      for (const [button, name] of MENU_BUTTONS) if (p.buttons[button]?.pressed) held.add(name);
      if (!held.has('left') && !held.has('right')) {
        const x = stickAxis(p.axes[0] ?? 0); if (x) held.add(x < 0 ? 'left' : 'right');
      }
      if (!held.has('up') && !held.has('down')) {
        const y = stickAxis(p.axes[1] ?? 0); if (y) held.add(y < 0 ? 'up' : 'down');
      }
      const previous = menuHeld.get(p.index);
      const repeat = new Map<MenuAction, number>();
      for (const name of held) {
        const edge = !previous?.held.has(name);
        const direction = name !== 'confirm' && name !== 'back' && name !== 'pause';
        const due = previous?.repeat.get(name);
        if (menuOpen && direction) {
          if (edge) repeat.set(name, now + REPEAT_DELAY);
          else if (due !== undefined) repeat.set(name, now >= due ? now + REPEAT_INTERVAL : due);
        }
        if ((menuOpen || name === 'pause') && (edge || (menuOpen && due !== undefined && now >= due))) action ??= name;
      }
      menuHeld.set(p.index, { held, repeat });
    }
    return action;
  }

  function poll(): void {
    const live = livePads();
    const menuOpen = host.menuOpen(), action = readMenu(live, menuOpen);
    if (freshPress(live)) host.padPress?.();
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
    const capturing = capture !== null;
    if (capture) pollCapture(capture, live);
    if (capturing) { release(0); release(1); setActive(); return; }   // capture owns this poll, also the one it ends in
    if (lostPad && !host.menuOpen() && isMatchRunning(host.phase())) host.pauseGame();

    let paused = false;
    if (menuOpen) { if (action && host.menuOpen()) host.menuAction?.(action); }
    else if (action === 'pause' && !host.menuOpen() && isMatchRunning(host.phase())) { (host.padPause ?? host.pauseGame)(); paused = true; }
    // The menu owns this entire poll, even when its action starts/resumes play.
    if (menuOpen || host.menuOpen() || paused) { release(0); release(1); }
    else {
      for (let i = 0; i < 2; i++) {
        const ix = owner[i]; if (ix === null) continue;
        const p = live.get(ix)!, inp = inputs[i];
        const b = p.mapping === 'standard' ? host.bindings().pad : DEFAULT_BINDINGS.pad;   // other pads: fixed indices
        const pressed = (btn: number | null) => btn !== null && !!p.buttons[btn]?.pressed;
        const react = core.reactions?.[i];
        if (react && (host.reactionsOn?.() ?? true) && pressed(b.trigger)) {
          // Menu open: stick or D-pad aim, the wobble gets neutral input.
          if (!padHeld[i]) { padHeld[i] = true; openReaction(react); }
          const dpad = { up: pressed(b.aimUp), down: pressed(b.aimDown), left: pressed(b.aimLeft), right: pressed(b.aimRight) };
          const aim = dpad.up !== dpad.down || dpad.left !== dpad.right ? buttonAim(dpad) : { x: p.axes[0] ?? 0, y: p.axes[1] ?? 0 };
          react.aim.x = aim.x; react.aim.y = aim.y;
          inp.axis = 0; inp.jump = false; inp.jumpPressed = false;
          continue;
        }
        dropMenu(i, false);
        const dpad = (pressed(b.right) ? 1 : 0) - (pressed(b.left) ? 1 : 0);
        inp.axis = dpad !== 0 ? dpad : stickAxis(p.axes[0] ?? 0);
        const jump = pressed(b.jump) || pressed(b.jump2);
        if (jump && !inp.jump) inp.jumpPressed = true;
        inp.jump = jump;
      }
    }
    setActive();
  }
  function setActive(): void {
    const now = owner[0] !== null || owner[1] !== null;
    if (now !== active) { active = now; onActive(now); }
  }
  return {
    poll,
    has: side => owner[side] !== null,
    capture(onButton, onCancel) {
      const c: Capture = { onButton, onCancel, armed: false, ready: new Set() };
      capture = c;
      return () => { if (capture === c) capture = null; };
    },
    state() {
      const pads = [...livePads().values()];
      return { connected: pads.length > 0, standard: pads.some(p => p.mapping === 'standard') };
    },
  };
}
